// The to-do words of voice captures: nocha.toml's [voice] task_words, here "task" and "todo" (written
// before the server modules load, as an install's nocha.toml would be).
import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

fs.mkdirSync(process.env.NOCHA_HOME!, { recursive: true })
fs.writeFileSync(path.join(process.env.NOCHA_HOME!, 'nocha.toml'), '[voice]\ntask_words = ["task", "todo"]\nprice_per_hour = 0.5\n[folders]\ndaily = "Daily"\n')

const { addToDay, appendDictation, saveCaptureText, taskCue, undoCapture, usageThisMonth, logUsage } = await import('#/server/voice.server')
const { taskCuePattern } = await import('#/lib/task-cue')
const { read, vault } = await import('./helpers')

const day = new Date(2026, 11, 15, 14, 32)
const NOTE = 'Daily/2026-12-15'

describe('the task cue in voice captures', () => {
  it('takes "task" or "todo" at the start, however Muse punctuates it', () => {
    expect(taskCue('Task: call the bank')).toBe('Call the bank')
    expect(taskCue('task, call the bank.')).toBe('Call the bank.')
    expect(taskCue('Todo. Call the bank')).toBe('Call the bank')
    expect(taskCue('Todos call the bank')).toBe('Call the bank')
    expect(taskCue('  TASK - buy milk')).toBe('Buy milk')
  })

  it('leaves everything else alone', () => {
    expect(taskCue('Tasked with the report today')).toBeNull()
    expect(taskCue('The task is hard')).toBeNull()
    expect(taskCue('Task.')).toBeNull()
    expect(taskCue('Todo')).toBeNull()
  })

  it('makes a cued capture a to-do, and a plain one a Log line', () => {
    vault({ [NOTE]: '# Tue\n\n## Log\n' })
    expect(saveCaptureText('Task: call the bank', 'today', day)).toEqual({ id: NOTE, line: '- [ ] Call the bank', task: true })
    expect(saveCaptureText('lunch was good', 'today', day)).toEqual({ id: NOTE, line: '- 14:32 lunch was good' })
    expect(read(NOTE)).toBe('# Tue\n\n## Log\n- [ ] Call the bank\n- 14:32 lunch was good\n')
  })

  it('dictation at the end of a note has its time in the note of its day only', () => {
    vault({ [NOTE]: '# Tue\n', Oslo: '# Oslo\n' })
    appendDictation(NOTE, 'lunch was good', day)
    appendDictation('Oslo', 'lunch was good', day)
    expect(read(NOTE)).toMatch(/^- 14:32 lunch was good$/m)
    expect(read('Oslo')).toMatch(/^lunch was good$/m)
  })

  it('dictation at the end of its day’s note is a to-do with the cue, as Today’s', () => {
    vault({ [NOTE]: '# Tue\n' })
    expect(appendDictation(NOTE, 'Task: call the bank', day)).toMatchObject({ id: NOTE, task: true })
    expect(read(NOTE)).toBe('# Tue\n- [ ] Call the bank\n')
  })

  it('goes on where the text ends, above the to-dos at the bottom', () => {
    const todos = '\n\n## To do\n- [ ] a\n\n## Done\n- [x] b\n'
    expect(addToDay('- 09:00 up\n\nSome text' + todos, '- 14:32 x')).toBe('- 09:00 up\n\nSome text\n- 14:32 x' + todos)
    expect(addToDay('\n## To do\n- [ ] a\n', '- 14:32 x')).toBe('- 14:32 x\n\n## To do\n- [ ] a\n')
    expect(addToDay('## Log\n- 09:00 up' + todos, '- 14:32 x')).toBe('## Log\n- 09:00 up\n- 14:32 x' + todos)
    expect(addToDay('', '- 14:32 x')).toBe('- 14:32 x\n')
    expect(addToDay('text', '- 14:32 x')).toBe('text\n- 14:32 x\n')
  })

  it('the Task button makes any words a to-do, dropping the cue if said anyway', () => {
    vault({ [NOTE]: '# Tue\n' })
    saveCaptureText('pay rent', 'task', day)
    saveCaptureText('todo: pay the water bill', 'task', day)
    expect(read(NOTE)).toBe('# Tue\n- [ ] pay rent\n- [ ] Pay the water bill\n')
    expect(undoCapture(NOTE, '- [ ] pay rent')).toBe(true)
    expect(read(NOTE)).toBe('# Tue\n- [ ] Pay the water bill\n')
  })

  it('takes any words, in any language, and none at all', () => {
    const sv = taskCuePattern(['att göra'])
    expect(taskCue('Att göra: ring banken', sv)).toBe('Ring banken')
    expect(taskCue('att görande', sv)).toBeNull()
    expect(taskCue('Task: call the bank', null)).toBeNull()
  })

  it('costs what nocha.toml says: an hour at 0.5, failed requests free', () => {
    const before = usageThisMonth().cost
    logUsage(3_600_000, 'capture')
    logUsage(3_600_000, 'capture', 'refused')
    expect(usageThisMonth().cost - before).toBeCloseTo(0.5)
  })
})
