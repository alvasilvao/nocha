// Text into HTML, on the server or in the page.

/** Text made safe to put in HTML, as element content or in a quoted attribute value. */
export const escapeHtml = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
