// An invitation to write here, with who answers and that @ asks another: in a thread with no replies yet, and
// under a card's reply box.
import type { ThreadPage } from '#/functions/threads'

export function ReplyHint({ thread }: { thread: ThreadPage }) {
  const { answers, botAnswers, post, mentionable } = thread
  return (
    <>
      {!answers
        ? 'What do you think? Write it down here.'
        : botAnswers && post.author !== 'me'
          ? `Ask a question or say what you think. ${answers} remembers how it made this.`
          : `What’s on your mind about this? ${answers} will answer.`}
      {mentionable.length > 0 && ` Type @ to ask ${answers ? 'another' : 'an'} agent.`}
    </>
  )
}
