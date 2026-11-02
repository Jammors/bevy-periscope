import { Button } from '@/components/ui/button'

type PagerProps = { page: number; pageCount: number; onPageChange: (page: number) => void }

export function Pager({ page, pageCount, onPageChange }: PagerProps) {
  return (
    <div className="flex items-center justify-between gap-2">
      <Button
        variant="outline"
        size="sm"
        disabled={page === 0}
        onClick={() => onPageChange(page - 1)}
      >
        Previous
      </Button>
      <p className="text-sm text-muted-foreground">
        Page {page + 1} of {pageCount}
      </p>
      <Button
        variant="outline"
        size="sm"
        disabled={page === pageCount - 1}
        onClick={() => onPageChange(page + 1)}
      >
        Next
      </Button>
    </div>
  )
}
