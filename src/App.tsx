import React, { useState, useEffect, useCallback } from 'react'
import { useStore, ACCENT_PRESETS } from './store'
import { useFindReplace } from './hooks/useFindReplace'
import { useMarkdown } from './hooks/useMarkdown'
import { useHighlightTheme } from './hooks/useHighlightTheme'
import { useKeyboardShortcuts } from './hooks/useKeyboardShortcuts'
import { useDragDrop } from './hooks/useDragDrop'
import { openFile, saveFile, exportPDF, exportHTML } from './utils/fileOperations'
import { decodeContentFromUrl, shareContent } from './utils/shareUrl'

import { Toolbar } from './components/Toolbar'
import { Editor } from './components/Editor'
import { Preview } from './components/Preview'
// import { Sidebar } from './components/Sidebar'
import { FindBar } from './components/FindBar'
import { StatusBar } from './components/StatusBar'
import { KeyboardShortcuts } from './components/KeyboardShortcuts'
import { InstallGuide } from './components/InstallGuide'
import { BugReportModal } from './components/BugReportModal'
import { ColumnResizer } from './components/ColumnResizer'
import { DropOverlay } from './components/DropOverlay'
import { MobileTabBar } from './components/MobileTabBar'
import { MobileSwipe } from './components/MobileSwipe'
import { ReadingModeControls } from './components/ReadingModeControls'
import { TabBar } from './components/TabBar'

export const App: React.FC = () => {
  const {
    content,
    fileName,
    setFileName,
    setContent,
    isDarkMode,
    viewMode,
    showFindBar,
    setShowFindBar,
    readingMode,
    setReadingMode,
    fontSize,
    lineHeight,
    sepia,
    headingSpacing,
    addFile,
    closeAllFiles,
    columnRatio,
    fileHandle,
    setFileHandle,
    accentPreset,
    customAccentHex,
  } = useStore()

  const [isMobile, setIsMobile] = useState(false)
  const [showShortcuts, setShowShortcuts] = useState(false)
  const [showInstallGuide, setShowInstallGuide] = useState(false)
  const [showBugReport, setShowBugReport] = useState(false)
  const [bugScreenshot, setBugScreenshot] = useState<string | null>(null)

  // Sync theme class to body so body background and legacy selectors update
  useEffect(() => {
    document.body.classList.toggle('light-mode', !isDarkMode)
    document.body.classList.toggle('dark-mode', isDarkMode)
  }, [isDarkMode])

  // Apply accent color CSS variables when preset or mode changes
  useEffect(() => {
    if (!isDarkMode) return // Only custom accent in dark mode; light mode uses its own defaults
    const colors = ACCENT_PRESETS[accentPreset]
    const root = document.documentElement
    root.style.setProperty('--accent', colors.accent)
    root.style.setProperty('--accent-hover', colors.hover)
    root.style.setProperty('--accent-text', colors.text)
    return () => {
      root.style.removeProperty('--accent')
      root.style.removeProperty('--accent-hover')
      root.style.removeProperty('--accent-text')
    }
  }, [accentPreset, isDarkMode, customAccentHex])

  // Load highlight.js theme stylesheet
  useHighlightTheme()

  // Load shared content from URL on mount
  useEffect(() => {
    const sharedContent = decodeContentFromUrl()
    if (sharedContent) {
      setContent(sharedContent)
      setFileName('shared.md')
    }
  }, [])

  // Detect mobile mode (≤768px) — debounced to avoid losing editor content on rapid resize
  useEffect(() => {
    const checkMobile = () => setIsMobile(window.innerWidth <= 768)
    checkMobile()
    let timer: ReturnType<typeof setTimeout>
    const onResize = () => { clearTimeout(timer); timer = setTimeout(checkMobile, 150) }
    window.addEventListener('resize', onResize)
    return () => { window.removeEventListener('resize', onResize); clearTimeout(timer) }
  }, [])

  const { html } = useMarkdown(content, isDarkMode)
  const { currentIndex, matchCount, findNext, findPrev, doReplace, doReplaceAll, doFind } = useFindReplace(content)

  const isDragOver = useDragDrop({
    onFileDrop: useCallback((text: string, name: string) => {
      setContent(text)
      setFileName(name)
    }, [setContent, setFileName]),
  })

  useKeyboardShortcuts({
    openFile: handleOpen,
    saveFile: handleSave,
    saveFileAs: handleSaveAs,
    toggleTheme: () => useStore.setState((s) => ({ isDarkMode: !s.isDarkMode })),
    toggleFindBar: () => setShowFindBar(!showFindBar),
    exportPDF: handleExportPDF,
    exportHTML: handleExportHTML,
    cycleViewMode: handleCycleViewMode,
    share: handleShare,
    toggleReadingMode: () => setReadingMode(!readingMode),
    addTab: () => addFile('untitled.md'),
    toggleShortcuts: () => setShowShortcuts(!showShortcuts),
    closeModal: () => { setShowFindBar(false); setShowShortcuts(false); setShowBugReport(false) },
  })

  // Register service worker for PWA
  useEffect(() => {
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register(new URL('./sw.ts', import.meta.url), {
        type: 'module',
      }).catch((error) => {
        console.error('Service Worker registration failed:', error)
      })
    }
  }, [])

  async function handleOpen() {
    const result = await openFile()
    if (result) {
      setContent(result.content)
      setFileName(result.fileName)
      setFileHandle(result.handle ?? null)
    }
  }

  /** Write to the existing file handle, or fall back to Save As. */
  async function handleSave() {
    if (fileHandle) {
      try {
        const writable = await fileHandle.createWritable()
        await writable.write(content)
        await writable.close()
        return
      } catch {
        // Handle was revoked or permissions lost — fall through to Save As
      }
    }
    await handleSaveAs()
  }

  /** Always prompt for a new file location. */
  async function handleSaveAs() {
    const name = fileName || 'document.md'
    const isHtmlFile = /\.(html|htm)$/i.test(name)
    if ('showSaveFilePicker' in window) {
      try {
        const types = isHtmlFile
          ? [{ description: 'HTML', accept: { 'text/html': ['.html', '.htm'] } }]
          : [{ description: 'Markdown', accept: { 'text/markdown': ['.md', '.markdown'] } }]
        const handle = await (window as Window & typeof globalThis & { showSaveFilePicker: (opts: object) => Promise<FileSystemFileHandle> }).showSaveFilePicker({
          suggestedName: name,
          types,
        })
        const writable = await handle.createWritable()
        await writable.write(content)
        await writable.close()
        setFileName(handle.name)
        setFileHandle(handle)
        return
      } catch (e) {
        if ((e as Error).name === 'AbortError') return
      }
    }
    saveFile(content, name)
  }

  function handleExportPDF() {
    exportPDF(html, fileName || 'document.md')
  }

  function handleExportHTML() {
    exportHTML(html, fileName || 'document.md')
  }

  function handleCopyHTML() {
    navigator.clipboard.writeText(html).catch((err) => console.error('Copy HTML failed:', err))
  }

  function handleCycleViewMode() {
    const modes: Array<'split' | 'editor' | 'preview'> = ['split', 'editor', 'preview']
    const currentIndex = modes.indexOf(viewMode)
    const nextMode = modes[(currentIndex + 1) % modes.length]
    useStore.setState({ viewMode: nextMode })
  }

  async function handleShare() {
    const success = await shareContent(content, fileName || 'document.md')
    if (success && !navigator.share) {
      // Copied to clipboard (not using Web Share API)
      // Could show a toast notification here
    }
  }

  async function handleShowBugReport() {
    try {
      const html2canvas = (await import('html2canvas')).default
      const appEl = document.querySelector('.app') as HTMLElement
      const canvas = await html2canvas(appEl, { useCORS: true, scale: window.devicePixelRatio, logging: false })
      setBugScreenshot(canvas.toDataURL('image/png'))
    } catch {
      setBugScreenshot(null)
    }
    setShowBugReport(true)
  }

  return (
    <div className={`app ${isDarkMode ? 'dark-mode' : 'light-mode'} ${isMobile ? 'mobile' : ''}`}>
      <Toolbar
        onNew={() => addFile('untitled.md')}
        onNewHtml={() => addFile('untitled.html', '<!DOCTYPE html>\n<html lang="en">\n<head>\n  <meta charset="UTF-8">\n  <meta name="viewport" content="width=device-width, initial-scale=1.0">\n  <title>Untitled</title>\n  <style>\n    body { font-family: system-ui, sans-serif; padding: 20px; }\n  </style>\n</head>\n<body>\n  <h1>Hello World</h1>\n  <p>Start editing HTML here.</p>\n</body>\n</html>')}
        onOpen={handleOpen}
        onSave={handleSave}
        onSaveAs={handleSaveAs}
        onCloseAll={closeAllFiles}
        onExportHTML={handleExportHTML}
        onExportPDF={handleExportPDF}
        onCopyHTML={handleCopyHTML}
        onShare={handleShare}
        onShowFind={() => setShowFindBar(true)}
        onShowShortcuts={() => setShowShortcuts(true)}
        onShowInstallGuide={() => setShowInstallGuide(true)}
        onShowBugReport={handleShowBugReport}
        onToggleReadingMode={() => setReadingMode(!readingMode)}
        readingMode={readingMode}
        fileName={fileName}
        onFileNameChange={setFileName}
      />

      {!isMobile && <TabBar />}

      {readingMode && <ReadingModeControls />}

      <FindBar
        visible={showFindBar}
        matchCount={matchCount}
        currentMatch={currentIndex}
        onClose={() => setShowFindBar(false)}
        onFind={doFind}
        onNext={findNext}
        onPrev={findPrev}
        onReplace={doReplace}
        onReplaceAll={doReplaceAll}
      />

      {readingMode ? (
        <div className="reading-mode-container" style={{ fontSize: `${fontSize}px`, lineHeight: lineHeight, filter: sepia ? 'sepia(0.3)' : 'none', ['--heading-spacing' as string]: headingSpacing }}>
          <Preview />
        </div>
      ) : isMobile ? (
        <>
          <MobileSwipe>
            <div className="swipe-pane editor-pane">
              <Editor
                onContentChange={(newContent) => {
                  setContent(newContent)
                  doFind(newContent)
                }}
              />
            </div>

            <div className="swipe-pane split-pane">
              <div className="editor-pane">
                <Editor
                  onContentChange={(newContent) => {
                    setContent(newContent)
                    doFind(newContent)
                  }}
                />
              </div>
              <ColumnResizer />
              <div className="preview-pane">
                <Preview />
              </div>
            </div>

            <div className="swipe-pane preview-pane">
              <Preview />
            </div>
          </MobileSwipe>
          <MobileTabBar />
        </>
      ) : (
        <div className={`main-container view-${viewMode}`}>
          <div
            className="editor-pane"
            style={viewMode === 'split' ? { flex: `0 0 ${columnRatio * 100}%` } : undefined}
          >
            <Editor
              onContentChange={(newContent) => {
                setContent(newContent)
                doFind(newContent)
              }}
            />
          </div>

          {viewMode === 'split' && <ColumnResizer />}

          <div
            className="preview-pane"
            style={viewMode === 'split' ? { flex: `0 0 ${(1 - columnRatio) * 100}%` } : undefined}
          >
            <Preview />
          </div>
        </div>
      )}

      <StatusBar />

      <KeyboardShortcuts visible={showShortcuts} onClose={() => setShowShortcuts(false)} />
      <InstallGuide visible={showInstallGuide} onClose={() => setShowInstallGuide(false)} />
      <BugReportModal visible={showBugReport} onClose={() => setShowBugReport(false)} screenshot={bugScreenshot} />

      <DropOverlay visible={isDragOver} />
    </div>
  )
}
