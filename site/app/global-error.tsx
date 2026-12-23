'use client'
/** Shown only when the frame of the page itself breaks, so it needs nothing from the rest of the site. */
export default function GlobalError() {
  return <html lang="en"><body style={{ font: '18px/1.5 system-ui, sans-serif', margin: 0, padding: '15vh 24px', background: '#dfe6e4', color: '#10292b' }}><main style={{ maxWidth: 560, margin: '0 auto' }}><h1>This page broke.</h1><p>Nothing here counts as a pass. Load it again, or start from the first page.</p><p><button type="button" onClick={() => location.reload()} style={{ font: 'inherit', padding: '10px 18px' }}>Load it again</button> <a href="/" style={{ color: 'inherit', marginLeft: 16 }}>First page</a></p></main></body></html>
}
