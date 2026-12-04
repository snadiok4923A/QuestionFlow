import { useEffect, useMemo, useState } from 'react'
import { ChevronLeft, ChevronRight, FileText, ScanText } from 'lucide-react'
import { loadFile } from '../lib/db'
import { useApp } from '../store/AppStore'
import { Badge, Button, Modal } from './ui'

export function DocumentPreview({
  open,
  onClose,
  initialPage,
}: {
  open: boolean
  onClose: () => void
  initialPage?: number
}) {
  const { session } = useApp()
  const [blobUrl, setBlobUrl] = useState<string | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [pageIndex, setPageIndex] = useState(0)

  const pages = session?.doc?.pageTexts ?? []

  useEffect(() => {
    if (!open || !session?.doc?.hasOriginal) {
      setBlobUrl(null)
      return
    }
    let revoked: string | null = null
    let cancelled = false
    ;(async () => {
      try {
        const blob = await loadFile(session.id)
        if (!blob || cancelled) {
          if (!cancelled) setLoadError('The original file is no longer stored. The extracted text is shown instead.')
          return
        }
        const url = URL.createObjectURL(blob)
        revoked = url
        setBlobUrl(url)
      } catch {
        setLoadError('The original file could not be opened.')
      }
    })()
    return () => {
      cancelled = true
      if (revoked) URL.revokeObjectURL(revoked)
    }
  }, [open, session?.id, session?.doc?.hasOriginal])

  useEffect(() => {
    if (!open) return
    setLoadError(null)
    const target = initialPage ? pages.findIndex((p) => p.page === initialPage) : 0
    setPageIndex(target >= 0 ? target : 0)
  }, [open, initialPage, pages.length])

  const current = pages[pageIndex]

  const content = useMemo(() => {
    if (blobUrl) {
      return (
        <iframe
          title="Original document"
          src={blobUrl}
          className="h-[64vh] w-full rounded-xl border border-line bg-white"
        />
      )
    }
    if (!pages.length) {
      return (
        <p className="py-10 text-center text-xs text-ink-3">
          No stored document text is available for this session.
        </p>
      )
    }
    return (
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 text-[11px] text-ink-3">
            <FileText className="h-3.5 w-3.5" />
            Page {current?.page} of {pages.length}
          </div>
          <div className="flex items-center gap-1">
            <Button
              size="sm"
              onClick={() => setPageIndex((i) => Math.max(0, i - 1))}
              disabled={pageIndex === 0}
            >
              <ChevronLeft className="h-3.5 w-3.5" />
              Previous
            </Button>
            <Button
              size="sm"
              onClick={() => setPageIndex((i) => Math.min(pages.length - 1, i + 1))}
              disabled={pageIndex >= pages.length - 1}
            >
              Next
              <ChevronRight className="h-3.5 w-3.5" />
            </Button>
          </div>
        </div>
        <pre className="max-h-[58vh] overflow-auto whitespace-pre-wrap rounded-xl border border-line bg-app/60 p-4 font-sans text-xs leading-relaxed text-ink-2">
          {current?.text || 'This page has no extracted text.'}
        </pre>
      </div>
    )
  }, [blobUrl, pages, pageIndex, current])

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={session?.doc?.name ?? 'Document preview'}
      description="The source document is stored only in this browser."
      width="max-w-4xl"
      footer={
        <Button size="sm" onClick={onClose}>
          Close preview
        </Button>
      }
    >
      <div className="space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          {session?.doc?.pages && <Badge tone="neutral">{session.doc.pages} pages</Badge>}
          {session?.doc?.usedOcr && (
            <Badge tone="amber">
              <ScanText className="h-3 w-3" /> OCR used
            </Badge>
          )}
          {!blobUrl && pages.length > 0 && (
            <span className="text-[11px] text-ink-3">
              Showing extracted text — the original preview is available for uploaded PDFs.
            </span>
          )}
        </div>
        {loadError && (
          <p className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-200">
            {loadError}
          </p>
        )}
        {content}
      </div>
    </Modal>
  )
}
