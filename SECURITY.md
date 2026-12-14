# Security

## Reporting a vulnerability

Please don't open a public issue for a security problem in Periscope. Report it privately through GitHub instead: on the repository's **Security** tab, click **Report a vulnerability**. Include what an attacker could do, and the steps or a link that shows it.

There is no fixed response time, but every report gets a reply. Fixes go out in a new release, with a line in the [changelog](CHANGELOG.md).

Problems in BRP or Bevy itself belong with [Bevy](https://github.com/bevyengine/bevy/security).

## Using BRP safely

BRP has no authentication. Anything that can reach its port can read and change your running app.

- Only turn on BRP in development builds.
- Set `Access-Control-Allow-Origin` to Periscope's address, never `*`. With `*`, any website you visit can read your app's data.
- That header doesn't stop a website from sending write requests it can't read the answer to. That's one more reason to keep BRP out of release builds.

## Periscope's address

Your app trusts whatever page is served at the address in its `Access-Control-Allow-Origin` header, which is `http://localhost:15700` for Periscope. Any other project you serve on that port gets the same access to your app, which is why Periscope doesn't use Vite's default port, 5173. Don't run something else on 15700 while BRP is on.

Periscope keeps a few things in your browser's local storage for that address: the app you last connected to, saved queries, pins, and Ask's settings, including the model server's API key if you set one. Anything served at the same address can read them.

## Links

A link can name an app with `?app=`. Periscope connects straight away only to an app on your own computer, or to the one you last connected to. For an app anywhere else it fills in the address and waits for you to click **Connect**, so a link can't quietly point Periscope at someone else's server.

## The built page

The built page sets a Content Security Policy. Scripts can only come from Periscope's own files, so even if a value from your app reached the page as HTML, it couldn't run. Requests aren't limited, since BRP and the Ask model server can be at any address you enter.
