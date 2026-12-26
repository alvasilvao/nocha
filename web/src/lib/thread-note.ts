/** The note a post's thread is kept in (server/thread-notes.server.ts): beside the post's, in Threads/. */
export const threadNoteOf = (post: { id: number; noteId: string | null }) =>
  post.noteId ? post.noteId.replace(/\/([^/]+)$/, '/Threads/$1') : `Inbox/Thread ${post.id}`
