import { expect, type Page, test } from '@playwright/test'

const MODEL_URL = 'http://localhost:8080/v1'

test.beforeEach(async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Connect' }).click()
  await expect(page.getByRole('button', { name: 'Disconnect' })).toBeVisible()
})

type Delta = Record<string, unknown>
type ChatRequest = { messages: { role: string; content?: string }[] }

// The page and the fake server are on different origins, like a real llama-server.
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': '*',
}

/**
 * Stands in for llama-server. Each chat request gets the next reply, which can read the
 * request, for instance to name the entity a tool found. Returns the requests it saw.
 */
async function fakeModel(page: Page, replies: ((request: ChatRequest) => Delta[])[]) {
  const requests: ChatRequest[] = []
  await page.route(`${MODEL_URL}/**`, async (route) => {
    const request = route.request()
    if (request.method() === 'OPTIONS') {
      return route.fulfill({ status: 204, headers: CORS })
    }
    if (request.url().endsWith('/models')) {
      return route.fulfill({ headers: CORS, json: { data: [{ id: 'qwen3-8b' }] } })
    }
    const body = request.postDataJSON() as ChatRequest
    requests.push(body)
    const deltas = (replies.shift() ?? (() => [{ content: 'Out of script.' }]))(body)
    // Usage comes in a chunk of its own, after the last delta, as servers send it.
    const chunk = (delta: Delta) => ('usage' in delta ? { choices: [], usage: delta.usage } : { choices: [{ delta }] })
    const stream = deltas.map((delta) => `data: ${JSON.stringify(chunk(delta))}\n\n`).join('')
    return route.fulfill({ headers: { ...CORS, 'Content-Type': 'text/event-stream' }, body: `${stream}data: [DONE]\n\n` })
  })
  return requests
}

function askPanel(page: Page) {
  return page.getByRole('region', { name: 'Ask' })
}

/** Opens Ask with a, and saves the default server on first use. */
async function openAsk(page: Page) {
  await page.keyboard.press('a')
  const panel = askPanel(page)
  await expect(panel).toBeVisible()
  await panel.getByRole('button', { name: 'Save' }).click()
  return panel
}

async function askQuestion(page: Page, question: string) {
  const input = askPanel(page).getByLabel('Question')
  await input.fill(question)
  await input.press('Enter')
}

test('sets up the server, and tests the connection', async ({ page }) => {
  await fakeModel(page, [])
  await page.getByRole('button', { name: 'Ask about your game' }).click()
  const panel = askPanel(page)
  await expect(panel.getByLabel('Server')).toHaveValue(MODEL_URL)

  await panel.getByRole('button', { name: 'Test connection' }).click()
  await expect(panel.getByRole('status')).toHaveText('Connected. Serving qwen3-8b.')

  await panel.getByRole('button', { name: 'Save' }).click()
  await expect(panel.getByLabel('Question')).toBeFocused()
})

test("tells the model the game's types, and sends no tools", async ({ page }) => {
  const requests = await fakeModel(page, [() => [{ content: "I can't look that up yet." }]])
  const panel = await openAsk(page)

  await askQuestion(page, 'What is Difficulty set to?')

  await expect(panel.getByText("I can't look that up yet.")).toBeVisible()
  // Tools are for an MCP server to provide, so there are none, and the model is told so.
  expect(requests[0]).not.toHaveProperty('tools')
  const prompt = requests[0].messages[0].content!
  expect(prompt).toContain("You have no tools")
  expect(prompt).toMatch(/components: .*Health/)
  expect(prompt).toMatch(/resources: .*Difficulty/)
})

test("says when it can't reach the server", async ({ page }) => {
  await page.route(`${MODEL_URL}/**`, (route) => route.abort())
  const panel = await openAsk(page)

  await askQuestion(page, 'Anything?')

  await expect(panel.getByRole('alert')).toContainText(`Couldn't reach ${MODEL_URL}`)
})

test('folds thinking away, and shows how much context is used', async ({ page }) => {
  await fakeModel(page, [
    () => [
      { content: '<think>The user wants a count.</think>' },
      { content: 'Health is on 100 entities.' },
      { usage: { prompt_tokens: 3000, completion_tokens: 200, total_tokens: 3200 } },
    ],
  ])
  // Added last, so it answers before the fake model's catch-all, with vLLM's context size.
  await page.route(`${MODEL_URL}/models`, (route) =>
    route.fulfill({ headers: CORS, json: { data: [{ id: 'qwen3', max_model_len: 14000 }] } }),
  )
  const panel = await openAsk(page)

  await askQuestion(page, 'How many have Health?')

  await expect(panel.getByText('Health is on 100 entities.')).toBeVisible()
  // The thinking is there, folded under a summary, not in the answer.
  await expect(panel.getByText('The user wants a count.')).toBeHidden()
  await panel.getByText(/^Thought for \d+s$/).click()
  await expect(panel.getByText('The user wants a count.')).toBeVisible()
  await expect(panel.getByText('3.2k of 14k tokens')).toBeVisible()
})

test('retries the last question, and ↑ brings it back', async ({ page }) => {
  const requests = await fakeModel(page, [() => [{ content: 'First try.' }], () => [{ content: 'Second try.' }]])
  const panel = await openAsk(page)

  await askQuestion(page, 'Who is hurt?')
  await expect(panel.getByText('First try.')).toBeVisible()

  await panel.getByRole('button', { name: 'Retry' }).click()
  await expect(panel.getByText('Second try.')).toBeVisible()
  await expect(panel.getByText('First try.')).toHaveCount(0)
  // Asked again from where it was, not after the first answer.
  expect(requests[1].messages.map(({ role }) => role)).toEqual(['system', 'user'])

  const input = panel.getByLabel('Question')
  await input.press('ArrowUp')
  await expect(input).toHaveValue('Who is hurt?')
})
