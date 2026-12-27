// Settings → Welcome. What Nocha is for, in a few lines: a new install opens here once (routes/index.tsx), and it's in
// Nocha's menu too and on top of Finish setting up. How it works is for the steps to say (components/SetupList.tsx).
// It must stay true to what the jobs Nocha comes with do (templates/<name>/prompt.md).
import { useLoaderData } from '@tanstack/react-router'
import { ArrowRight } from 'lucide-react'
import { SetupStepLink } from '#/components/SetupStepLink'
import { buttonVariants } from '#/components/ui/button'
import { useStepHere } from '#/hooks/use-device-steps'
import { FIRST, STEPS, nextStep } from '#/lib/setup-steps'

const HELP = [
  { icon: '🗒', title: 'Tidy up.', text: 'Write today, and tomorrow morning your note is clear, with its to-dos gathered. Your original is kept.' },
  { icon: '🌱', title: 'Develop your ideas.', text: 'They gather what you write about each one, find things to read on it, and think it through with you when you ask.' },
  { icon: '🧵', title: 'Remember what you’d forget.', text: 'The call you said you’d make, the plan you left halfway.' },
  { icon: '🎓', title: 'Learn and discover.', text: 'Short lessons on what you’re learning, and things to read, watch or listen to, picked from your notes.' },
]

export function Welcome() {
  const left = useLoaderData({ from: '__root__', select: (d) => d.setup.left })
  const next = nextStep(left.filter(useStepHere()))
  return (
    <section id="welcome" className="max-w-xl space-y-5 pb-[20vh]">
      <h2 className="text-2xl font-semibold">Write rough notes. Agents take it from there.</h2>
      <p>Write or dictate a little every day: what happened, what you’re thinking about, what you want to do.</p>
      <p>Nocha’s agents read your notes and help you:</p>
      <ul className="space-y-3">
        {HELP.map((h) => (
          <li key={h.title} className="flex gap-3">
            <span aria-hidden>{h.icon}</span>
            <span>
              <b className="font-semibold">{h.title}</b> <span className="text-muted-foreground">{h.text}</span>
            </span>
          </li>
        ))}
      </ul>
      <p>The more you write, the more they can help. Your notes are plain files in a folder on your computer, and your AI gets what its agents read.</p>
      {next && (
        <SetupStepLink step={next} className={buttonVariants()}>
          {FIRST.includes(next) ? 'Set up Nocha' : `Next: ${STEPS[next].name}`} <ArrowRight className="size-4" />
        </SetupStepLink>
      )}
    </section>
  )
}
