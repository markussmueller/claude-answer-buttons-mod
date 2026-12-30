import { expect, test } from 'claude-code/testing'

import { buttonText, findPoints, isYesNo, rowTag } from '../hooks/points'

const REPLY = [
  '**Three things need you**',
  '',
  '1. Merge the upload fix now (PR 1196)?',
  '2. Send the draft to the client today?',
  '3. Desk setup ABC-614: which kit should we buy?',
  '   A. Starter set, about USD 31',
  '   B. Full set with a lamp, about USD 82',
  '   C. Nothing for now',
  '',
  'The rest is done and needs nothing.',
].join('\n')

const MESSAGE = {
  plugin: 'answer-buttons',
  component: 'AssistantMessage',
  requestId: 'msg-1',
  props: { text: REPLY, isFirstOfReply: true },
} as const

test('the parser finds the three points and their options', () => {
  const points = findPoints(REPLY)
  expect(points.map(p => p.ref)).toEqual(['1', '2', 'ABC-614'])
  expect(points[2]?.choices.map(c => c.label)).toEqual(['A', 'B', 'C'])
  expect(points[0]?.choices).toEqual([])
})

test('statements, code and lists without a question get no buttons', () => {
  expect(findPoints('1. Done.\n2. Merged.\n\n```\n1. what?\n```')).toEqual([])
  expect(findPoints('**Shall I send it?**').map(p => p.id)).toEqual(['Q1'])
  expect(findPoints('1. Fixed the upload. Why? Because the key expired.')).toEqual([])
  expect(findPoints('2. Did I miss anything? No, all parts checked.')).toEqual([])
  expect(findPoints('1. He asked «Did you fix it?» and it is fixed.')).toEqual([])
})

test('the reviewer cases: sentences, far options, open questions, repeats', () => {
  const sentence = findPoints('**Shall I merge it?**\nA green run on main proves it.')
  expect(sentence[0]?.choices).toEqual([])
  expect(sentence[0]?.isYesNo).toBe(true)

  const far = findPoints('**Shall I merge it?**\n\nIt is green.\n\n## Appendix\nA. one\nB. two')
  expect(far[0]?.choices).toEqual([])

  expect(isYesNo('**Which one?**')).toBe(false)
  expect(isYesNo('**Merge now or wait for Monday?**')).toBe(false)
  // Quoted text is a draft for someone else: no buttons.
  expect(findPoints('> **Shall I send it?**').length).toBe(0)

  const loose = findPoints('**Which route?**\n\n1. Spare account (my pick): slow.\n\n2. Main account: fast.\n\n3. Queue: 17 days.')
  expect(loose[0]?.choices.map(c => c.label)).toEqual(['1', '2', '3'])

  const twice = findPoints('1. First?\n\ntext\n\n1. Again?')
  expect(twice.map(p => p.id)).toEqual(['1', '1b'])

  const refs = findPoints('**Which first?**\nA. ABC-614 kits\nB. XY-742 code')
  expect(refs[0]?.ref).toBe('Q1')
})

test('tap two points and reply to the third, on every surface', async ($, on) => {
  const sent: string[] = []
  const filled: string[] = []
  on('prompt.submit', (_, e) => {
    sent.push(e.text)
    return { text: e.text }
  })
  on('prompt.fill', (_, e) => {
    filled.push(e.text)
    return { isFilled: true, text: e.text, cursor: e.text.length }
  })
  for (const surface of ['desktop', 'mobile', 'terminal', 'vscode'] as const) {
    sent.length = 0
    filled.length = 0

    const ui = await $.ui.mount({ ...MESSAGE, requestId: `msg-${surface}`, surface })
    const id = `msg-${surface}`

    await ui.press({ key: `${id}#1:yes` })
    await ui.press({ key: `${id}#3:B` })
    await ui.press({ key: `${id}#2:reply` })

    expect(sent).toEqual([
      '1 «Merge the upload fix now (PR 1196)?»: yes',
      'ABC-614 «Desk setup ABC-614: which kit should we buy?»: B (Full set with a lamp, about USD 82)',
    ])
    expect(filled).toEqual(['2 «Send the draft to the client today?»: '])

    // The tapped points now show what was sent; the third keeps its buttons.
    // Each as its button read, beside its tag: "✓ Yes", "✓ B · ...".
    expect((await ui.find({ type: 'Text', text: /^✓ Yes$/ }))).toBeDefined()
    expect((await ui.find({ type: 'Text', text: /^✓ B · \S/ }))).toBeDefined()
    expect((await ui.find({ type: 'Text', text: /sent:/ }))).toBeUndefined()
    expect(await ui.find({ key: `${id}#2:yes` })).toBeDefined()
    expect(await ui.find({ key: `${id}#1:yes` })).toBeUndefined()

    // "Change" brings the buttons back.
    await ui.press({ key: `${id}#1:again` })
    expect(await ui.find({ key: `${id}#1:yes` })).toBeDefined()
    await ui.unmount()
  }
})

test('a reply with nothing to answer gets no answer buttons', async $ => {
  const ui = await $.ui.mount({
    ...MESSAGE,
    surface: 'terminal',
    props: { text: 'All done. The fix is live.', isFirstOfReply: true },
  })
  expect(await ui.find({ type: 'Button' })).toBeUndefined()
  await ui.unmount()
})

test('right-click a passage: reply puts it in the reply bar, yes sends at once', async ($, on) => {
  const sent: string[] = []
  on('prompt.submit', (_, e) => {
    sent.push(e.text)
    return { text: e.text }
  })
  const menu = await $.ui.mount({
    plugin: 'answer-buttons',
    surface: 'desktop',
    component: 'ContextMenu',
    props: { selection: { text: 'Move the reminder to Monday' } },
  })
  await menu.press({ key: 'fs-yes' })
  expect(sent).toEqual(['«Move the reminder to Monday»: yes'])
  await menu.press({ key: 'fs-reply' })
  await menu.unmount()

  const bar = await $.ui.mount({
    plugin: 'answer-buttons',
    surface: 'desktop',
    component: 'AbovePrompt',
    // Only what the bar reads; the rest of the band's props do not matter here.
    props: { hasSurvey: false, isCollapsed: false, isWorking: false } as never,
  })
  expect(await bar.find({ type: 'Text', text: 'Reply to Claude' })).toBeDefined()
  expect(await bar.find({ type: 'Text', text: 'Move the reminder to Monday' })).toBeDefined()
  await bar.unmount()

  // The engine stores each prompt as a row; the mod keeps the quote by row id.
  const store = (uuid: string, text: string) =>
    $.session.append({
      message: { type: 'user', role: 'user', content: [{ type: 'text', text }] },
      door: 'prompt',
      origin: { kind: 'composer' },
      uuid,
    } as never)

  // The next message the person sends carries the passage, and the bar clears.
  await $.prompt.submit({ text: 'Make it Tuesday', origin: { kind: 'composer' } } as never)
  expect(sent[1]).toBe('> Move the reminder to Monday\n\nMake it Tuesday')
  await store('row-1', sent[1] ?? '')
  await $.prompt.submit({ text: 'Thanks', origin: { kind: 'composer' } } as never)
  expect(sent[2]).toBe('Thanks')
  await store('row-2', sent[2] ?? '')

  // A second reply with the same words, to another passage.
  const again = await $.ui.mount({
    plugin: 'answer-buttons',
    surface: 'desktop',
    component: 'ContextMenu',
    props: { selection: { text: 'Book the meeting room' } },
  })
  await again.press({ key: 'fs-reply' })
  await again.unmount()
  await $.prompt.submit({ text: 'Make it Tuesday', origin: { kind: 'composer' } } as never)
  await store('row-3', sent[3] ?? '')

  // Each sent bubble shows what it replied to; other rows show nothing.
  const shows = async (requestId: string, text: string, kind = 'composer') => {
    const row = await $.ui.mount({
      plugin: 'answer-buttons',
      surface: 'desktop',
      component: 'UserMessage',
      requestId,
      props: { text, origin: { kind }, isExpanded: true } as never,
    })
    const monday = (await row.find({ type: 'Text', text: /^↩.*Monday/ })) !== undefined
    const room = (await row.find({ type: 'Text', text: /^↩.*room/ })) !== undefined
    await row.unmount()
    return monday ? 'Monday' : room ? 'room' : 'none'
  }
  expect(await shows('row-1', 'Make it Tuesday')).toBe('Monday')
  expect(await shows('row-3', 'Make it Tuesday')).toBe('room')
  expect(await shows('row-2', 'Thanks')).toBe('none')
  expect(await shows('row-9', 'A note from another session', 'peer')).toBe('none')
  // Drawn from the sent text (a queued message): the app shows the quote itself.
  expect(await shows('row-1', sent[1] ?? '')).toBe('none')
})

test('right-click a reply with nothing selected: reply to it, or to one of its questions', async ($, on) => {
  const filled: string[] = []
  on('prompt.fill', (_, e) => {
    filled.push(e.text)
    return { isFilled: true, text: e.text, cursor: e.text.length }
  })
  const reply = await $.ui.mount({ ...MESSAGE, requestId: 'msg-menu', surface: 'desktop' })
  const menu = await $.ui.mount({
    plugin: 'answer-buttons',
    surface: 'desktop',
    component: 'ContextMenu',
    props: { row: { component: 'AssistantMessage', requestId: 'msg-menu' } },
  })
  expect(await menu.find({ key: 'fs-reply' })).toBeDefined()
  expect(await menu.find({ key: 'fs-yes' })).toBeUndefined()
  await menu.press({ key: 'fs-q:2' })
  expect(filled[0]).toMatch(/^2 «/)
  await menu.unmount()
  await reply.unmount()
})

test('a prompt that does not go through leaves the buttons in place', async ($, on) => {
  on('prompt.submit', () => ({ drop: 'refused in this test' }))
  const ui = await $.ui.mount({ ...MESSAGE, requestId: 'msg-drop', surface: 'desktop' })
  await ui.press({ key: 'msg-drop#1:yes' })
  expect(await ui.find({ key: 'msg-drop#1:yes' })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /✓/ })).toBeUndefined()
  await ui.unmount()
})

// How agents often write questions with their choices inline.
const INLINE_NUMBERS = [
  '**WEB-1542: where should the "Learn more" button sit?**',
  '1: P7, button top right (recommended) · 2: P6, button under the text · 3: P5, button under the list',
].join('\n')
const INLINE_LETTERS = [
  '**OPS-1544: top up the team account by about 300?**',
  'A: I top it up (recommended) · B: I pay both now with another card · C: I move both to another card for good',
].join('\n')

const shown = (text: string) =>
  findPoints(text).map(p => ({
    ref: p.ref,
    isYesNo: p.isYesNo,
    choices: p.choices.map(c => `${c.label} · ${c.text}${c.isRecommended === true ? ' *' : ''}`),
  }))

test('choices inline in the question line get one button each', () => {
  expect(shown('**Which name: 1 `acme-live`, 2 `acme-collab`?**')).toEqual([
    { ref: 'Q1', isYesNo: false, choices: ['1 · acme-live', '2 · acme-collab'] },
  ])
  expect(shown('**Release it: 1 yes, 2 no?**')[0]?.choices).toEqual(['1 · yes', '2 · no'])
  expect(shown('**Which one: A `alpha` / B "beta" or C gamma?**')[0]?.choices).toEqual([
    'A · alpha',
    'B · "beta"',
    'C · gamma',
  ])
})

test('choices on the line under the question, numbers or letters', () => {
  expect(shown(INLINE_NUMBERS)).toEqual([
    {
      ref: 'WEB-1542',
      isYesNo: false,
      choices: [
        '1 · P7, button top right *',
        '2 · P6, button under the text',
        '3 · P5, button under the list',
      ],
    },
  ])
  expect(shown(INLINE_LETTERS)).toEqual([
    {
      ref: 'OPS-1544',
      isYesNo: true,
      choices: [
        'A · I top it up *',
        'B · I pay both now with another card',
        'C · I move both to another card for good',
      ],
    },
  ])
  expect(shown('**Which name?**\n1. acme-live\n2. acme-collab')[0]?.choices).toEqual([
    '1 · acme-live',
    '2 · acme-collab',
  ])
})

test('open questions after a colon lead-in, also German, get no Yes/No', () => {
  expect(isYesNo('**Which name: tell me?**')).toBe(false)
  expect(isYesNo('**WEB-1542: where should it sit?**')).toBe(false)
  expect(isYesNo('**Welche Farbe: die alte?**')).toBe(false)
  expect(isYesNo('**ABC-9: wann soll es raus?**')).toBe(false)
})

test('a plain yes/no point and prose with numbers stay as they were', () => {
  expect(shown('2. Send it today?')).toEqual([{ ref: '2', isYesNo: true, choices: [] }])
  expect(findPoints('Version 1.88.2 is live since 10:16.')).toEqual([])
  // Numbered questions below each other stay separate points.
  expect(findPoints('**Two things?**\n1. Merge it?\n2. Send it?').map(p => p.id)).toEqual(['Q1', '1', '2'])
})

test('tapping a choice sends it as written; the recommended one is the main button', async ($, on) => {
  const sent: string[] = []
  on('prompt.submit', (_, e) => {
    sent.push(e.text)
    return { text: e.text }
  })
  const text = `**Which name: 1 \`acme-live\`, 2 \`acme-collab\`?**\n\n${INLINE_NUMBERS}\n\n\n${INLINE_LETTERS}`
  const ui = await $.ui.mount({ ...MESSAGE, requestId: 'msg-c', surface: 'desktop', props: { text, isFirstOfReply: true } })
  expect(await ui.find({ key: 'msg-c#Q1:yes' })).toBeUndefined()
  expect((await ui.find({ key: 'msg-c#Q1:1' }))?.text).toBe('1 · acme-live')
  expect((await ui.find({ key: 'msg-c#Q2:1' }))?.props.variant).toBe('primary')
  expect((await ui.find({ key: 'msg-c#Q2:2' }))?.props.variant).toBeUndefined()
  expect(await ui.find({ key: 'msg-c#Q3:yes' })).toBeUndefined()
  await ui.press({ key: 'msg-c#Q1:2' })
  await ui.press({ key: 'msg-c#Q3:A' })
  expect(sent).toEqual([
    '«Which name: 1 acme-live, 2 acme-collab?»: 2 (acme-collab)',
    'OPS-1544 «OPS-1544: top up the team account by about 300?»: A (I top it up)',
  ])
  await ui.unmount()
})

test('each row is labelled with the number the reply shows, not its ticket id', () => {
  const tags = findPoints(
    ['1. Merge it now?', '2. WEB-212: publish the pricing page today?', '', '**Shall I send the draft?**'].join('\n'),
  ).map(rowTag)
  expect(tags).toEqual(['1', '2', ''])
})

test('desktop: every reply has a Reply that shows on hover; the terminal has none', async $ => {
  const plain = { ...MESSAGE, requestId: 'msg-plain', props: { text: 'All done. The fix is live.', isFirstOfReply: true } }
  const term = await $.ui.mount({ ...plain, surface: 'terminal' })
  expect(await term.find({ type: 'Button' })).toBeUndefined()
  await term.unmount()

  const desk = await $.ui.mount({ ...plain, surface: 'desktop' })
  await desk.press({ key: 'msg-plain:reply-all' })
  await desk.unmount()
  const bar = await $.ui.mount({
    plugin: 'answer-buttons',
    surface: 'desktop',
    component: 'AbovePrompt',
    // Only what the bar reads; the rest of the band's props do not matter here.
    props: { hasSurvey: false, isCollapsed: false, isWorking: false } as never,
  })
  expect(await bar.find({ type: 'Text', text: 'All done. The fix is live.' })).toBeDefined()
  await bar.unmount()
})

// The caption above a row repeated the whole line, choices and all, cut off
// mid-choice. It is the question alone now.
const TWO = [
  '**Set the build cache limit to 10,000 entries on all three machines: 1 yes (recommended), 2 not now?**',
  '',
  '**Also keep only your own 110 templates, the rest through the shared folder: 1 yes (recommended), 2 no, keep all 439 with 28 tags each?**',
].join('\n')

test('the caption is the question alone, in every shape the parser reads', () => {
  const captions = (text: string) => findPoints(text).map(p => p.question)
  expect(captions(TWO)).toEqual([
    'Set the build cache limit to 10,000 entries on all three machines',
    'Also keep only your own 110 templates, the rest through the shared folder',
  ])
  expect(captions('2. Send it: 1 today, 2 Monday?')).toEqual(['Send it'])
  expect(captions(INLINE_LETTERS)).toEqual(['OPS-1544: top up the team account by about 300?'])
  expect(captions('**Which name?**\n1. acme-live\n2. acme-collab')).toEqual(['Which name?'])
  expect(captions('**ABC-614: which kit: A starter, B full (recommended)?**')).toEqual(['ABC-614: which kit'])
  expect(captions('**Soll ich es senden: 1 ja (empfohlen), 2 nein?**')).toEqual(['Soll ich es senden'])
  expect(captions('**Merge it now (recommended)?**')).toEqual(['Merge it now?'])
  expect(captions('**Shall I send the draft?**')).toEqual(['Shall I send the draft?'])
})

test('the caption shows only the question; the buttons and the answer stay as they were', async ($, on) => {
  const sent: string[] = []
  on('prompt.submit', (_, e) => {
    sent.push(e.text)
    return { text: e.text }
  })
  const ui = await $.ui.mount({ ...MESSAGE, requestId: 'msg-x', surface: 'desktop', props: { text: TWO, isFirstOfReply: true } })
  const texts = (await ui.findAll({ type: 'Text' })).map(t => t.text)
  expect(texts).toContain('Set the build cache limit to 10,000 entries on all three machines')
  expect(texts).toContain('Also keep only your own 110 templates, the rest through the shared folder')
  expect(texts.some(t => /1 yes|…/.test(t ?? ''))).toBe(false)
  expect((await ui.find({ key: 'msg-x#Q1:1' }))?.text).toBe('1 · yes')
  expect((await ui.find({ key: 'msg-x#Q1:1' }))?.props.variant).toBe('primary')
  expect((await ui.find({ key: 'msg-x#Q1:2' }))?.text).toBe('2 · not now')
  // What a tap sends is unchanged: the same quote as before.
  await ui.press({ key: 'msg-x#Q1:1' })
  expect(sent[0]).toMatch(/^«Set the build cache limit to 10,000 entries on all three machines: 1 yes .*»: 1 \(yes\)$/)
  await ui.unmount()

  // One question alone: the line right above already says it, so no caption.
  const one = await $.ui.mount({
    ...MESSAGE,
    requestId: 'msg-one',
    surface: 'desktop',
    props: { text: TWO.split('\n')[0] ?? '', isFirstOfReply: true },
  })
  expect(await one.find({ type: 'Text', text: /build cache/ })).toBeUndefined()
  expect(await one.find({ key: 'msg-one#Q1:1' })).toBeDefined()
  await one.unmount()
})

// 10 Dec: long choices were cut mid-phrase at 40 characters. A choice written
// "label: what it changes" shows its label; others are cut at a word.
const LONG = [
  '**Stop saving the queue?**',
  'A. Yes, and delete (recommended): about 123 GB gone, the 1.2 TB queue dropped, archive about 78 GB.',
  'B. Yes, but keep every file already saved: the queue is dropped, the archive stays at 201 GB.',
  'C. No, keep saving as now: it grows by about 1.3 GB a day.',
].join('\n')

test('a long choice shows its label before the colon, else a cut at a word', async ($, on) => {
  const sent: string[] = []
  on('prompt.submit', (_, e) => {
    sent.push(e.text)
    return { text: e.text }
  })
  const ui = await $.ui.mount({ ...MESSAGE, requestId: 'msg-l', surface: 'desktop', props: { text: LONG, isFirstOfReply: true } })
  expect((await ui.find({ key: 'msg-l#Q1:A' }))?.text).toBe('A · Yes, and delete')
  expect((await ui.find({ key: 'msg-l#Q1:A' }))?.props.variant).toBe('primary')
  expect((await ui.find({ key: 'msg-l#Q1:B' }))?.text).toBe('B · Yes, but keep every file already saved')
  expect((await ui.find({ key: 'msg-l#Q1:C' }))?.text).toBe('C · No, keep saving as now')
  // The answer still carries the whole choice.
  await ui.press({ key: 'msg-l#Q1:C' })
  expect(sent).toEqual(['«Stop saving the queue?»: C (No, keep saving as now: it grows by about 1.3 GB a day)'])
  expect(await ui.find({ type: 'Text', text: '✓ C · No, keep saving as now' })).toBeDefined()
  await ui.unmount()

  // A short choice with a colon fits whole, as before.
  expect(buttonText('Main account: fast')).toBe('Main account: fast')
  // A long one without a colon is cut at a word, never mid-word.
  expect(buttonText('Move both cards to the other account for good and close the old one')).toBe(
    'Move both cards to the other account…',
  )
  // German, with the mark taken off first.
  const de = findPoints('**Archiv löschen?**\nA. Ja, löschen (empfohlen): etwa 123 GB frei, die Warteschlange fällt weg.')
  expect(de[0]?.choices[0]?.isRecommended).toBe(true)
  expect(buttonText(de[0]?.choices[0]?.text ?? '')).toBe('Ja, löschen')
  // A label of one short word says too little: cut at a word instead.
  expect(buttonText('Yes: about 123 GB gone, the 1.2 TB queue dropped, archive 78 GB')).toBe('Yes: about 123 GB gone, the 1.2 TB…')
})

// A reply that lists open points for someone else, then a draft e-mail with
// the same questions in a quote block. Nothing in it asks the reader.
const CONTENT = [
  'The supplier should answer four things before we order.',
  '',
  '1. **Delivery terms:** the contract names only the warehouse (clause 7.2), and our shop is not on that list. Which address do they deliver to, and can they confirm that in writing?',
  '2. **Pallets or boxes:** may they deliver on pallets, or should it come in boxes?',
  '3. **Missing parts** (out of stock or discontinued): what do they send instead, and do they still charge for it?',
  '4. **Price change on 1 July:** does the order date or the delivery date decide the price?',
  '',
  'A draft you could send as it is:',
  '',
  '> **Subject:** Order 590 – four questions',
  '>',
  '> Hello',
  '>',
  '> 1. Which address do you deliver to? Can you confirm that in writing?',
  '> 2. May you deliver on pallets, or should it come in boxes?',
  '> 3. What do you send for missing parts? Do you still charge for them?',
  '> 4. Does the order date or the delivery date decide the price?',
  '>',
  '> Kind regards',
  '',
  'Their answer to question 1 decides where we store the stock.',
].join('\n')

test('a list of open points and a quoted draft draw no rows at all', async $ => {
  expect(findPoints(CONTENT)).toEqual([])
  const ui = await $.ui.mount({ ...MESSAGE, requestId: 'msg-c2', surface: 'desktop', props: { text: CONTENT, isFirstOfReply: true } })
  // Only the hover ↩ for the whole reply, as under any reply without questions.
  expect((await ui.findAll({ type: 'Button' })).map(b => b.props.key)).toEqual(['msg-c2:reply-all'])
  await ui.unmount()
})

test('real questions keep their rows; open questions without choices get none', () => {
  const three = [
    'Three things before Friday.',
    '',
    '1. Which photo goes on the start page?',
    '   A. Mountain at dawn (recommended)',
    '   B. Team photo',
    '2. Which colour for the button?',
    '   A. Green',
    '   B. Black',
    '3. Who signs the offer?',
    '   A. You',
    '   B. Me',
  ].join('\n')
  expect(findPoints(three).map(p => `${p.id}:${p.choices.map(c => c.label).join('')}`)).toEqual(['1:AB', '2:AB', '3:AB'])

  const closed = 'The fix is green and reviewed.\n\n**Shall I release it today?**'
  expect(findPoints(closed).map(p => [p.id, p.isYesNo])).toEqual([['Q1', true]])

  const open = [
    'Before I write the offer I need three things from you:',
    '',
    '1. Which budget did they name on the phone?',
    '2. When do they want to go live?',
    '3. Who is their contact for the content?',
  ].join('\n')
  expect(findPoints(open)).toEqual([])
})

// Markus, 11 Dec 2026: a reply that used his questions as bold lead-ins and
// answered each on the same line drew "2 Yes No" under item 2 (item 1 drew
// none only because "Dumbledore or the Sorting Hat" read as "this or that?").
const ANSWERED_LEAD_INS = [
  'The problem as I take it: a stranger\'s issue must never sit unseen. I\'m setting that up now.',
  '',
  '**1. Is Dumbledore or the Sorting Hat watching today?** Not that I know of. A helper is checking the desks and the scheduled jobs, and I bring you what it finds.',
  '',
  '**2. Do you get e-mails?** By default GitHub e-mails the owner of a repository about new issues and pull requests. Whether that is switched on for you, and which address it goes to, is part of the same check.',
  '',
  '**3. The watch, being set up on the Mac Studio**',
  '',
  '- **When:** hourly between 07:00 and 20:00, plus once at 07:00 for the night.',
  '- **Security reports** reach you at once.',
  '',
  'Blind spot: what a stranger writes in an issue can be an attempt to steer an agent.',
  '',
  "**Up next:** what watches today, how GitHub's e-mails are set for you, and the watch after its first real run.",
].join('\n')

test('a question answered on its own line is a lead-in: no buttons', () => {
  expect(findPoints(ANSWERED_LEAD_INS)).toEqual([])
  // Text after the "?" on the same line, bold or not, numbered or not.
  expect(findPoints('**Do you get e-mails?** By default GitHub e-mails you.')).toEqual([])
  expect(findPoints('2. Do you get e-mails? By default GitHub e-mails you.')).toEqual([])
  expect(findPoints('1. Merge the fix now? It is green and reviewed.')).toEqual([])
  expect(findPoints('**Shall I send it?** Yes, it went out at 9.')).toEqual([])
})

test('real questions keep their buttons next to answered lead-ins', () => {
  const mixed = [
    '**1. Do you get e-mails?** Yes, at the main address.',
    '',
    '2. Merge the fix now?',
    '',
    '**Shall I send the draft?**',
    '',
    '**Which route?**',
    'A. Spare account (recommended)',
    'B. Main account',
  ].join('\n')
  const points = findPoints(mixed)
  expect(points.map(p => p.id)).toEqual(['2', 'Q1', 'Q2'])
  expect(points[2]?.choices.map(c => c.label)).toEqual(['A', 'B'])
  // A closing "(recommended)" or bracket after the "?" still asks.
  expect(findPoints('**Merge it now? (recommended)**').length).toBe(1)
  expect(findPoints('1. Merge it now? (PR 12)').length).toBe(1)
})

test('neighbours: a reason below asks, headings, quotes, tables and code never do', () => {
  // A question line with its reason or context on the next line still asks.
  const below = findPoints('**Shall I merge it?**\nIt is green and reviewed.')
  expect(below.map(p => p.isYesNo)).toEqual([true])
  expect(findPoints('1. Merge the fix now?\nIt is green and reviewed.').length).toBe(1)
  // A heading that ends in "?" titles a section.
  expect(findPoints('## Do you get e-mails?\nBy default GitHub e-mails you.')).toEqual([])
  expect(findPoints('### 2. Is it watched?')).toEqual([])
  // Quoted, tabled or fenced questions are text for someone else.
  expect(findPoints('> **Shall I send it?**\n> 1. Merge it?')).toEqual([])
  expect(findPoints('| 1. Merge it? | yes |')).toEqual([])
  expect(findPoints('```\n**Shall I send it?**\n```')).toEqual([])
})

// 21 Dec 2026: an audit of a few thousand real replies found hundreds that
// asked something and drew no row. The four shapes below covered most
// of them; each case is a real line from those replies.
const row = (text: string) =>
  findPoints(text).map(p => [p.question, p.choices.map(c => `${c.label}${c.isRecommended === true ? '*' : ''} ${c.text}`)])

test('an either/or gets one button per side', () => {
  expect(row('**Send it as is (ABC-1832), or change it first?**')).toEqual([
    ['Send it as is (ABC-1832), or change it first?', ['A Send it as is', 'B Change it first']],
  ])
  expect(row('**Should this go to Dana with the hexagon picture, or should I change the wording first (XY-1855)?**')[0]?.[1]).toEqual([
    'A Go to Dana with the hexagon picture',
    'B Change the wording first',
  ])
  // A short list after a colon, open question or not.
  expect(row('**Which one do we build: D2 or D1?**')[0]?.[1]).toEqual(['A D2', 'B D1'])
  expect(row('**Where shall we start: Billing, Home, or something you\'ve already noticed?**')[0]?.[1]).toEqual([
    'A Billing',
    'B Home',
    "C Something you've already noticed",
  ])
  expect(row('**Should I move the tests to the new server now (yes, or keep the old one)?**')[0]?.[1]).toEqual(['A Yes', 'B Keep the old one'])
  // Open questions without a list stay typed; a numbered list of points for
  // someone else stays text (a report for someone else).
  expect(findPoints('**Which page shall we tackle next?**')).toEqual([])
  expect(findPoints('**What should we polish first: the list, or the panel next to it, which?**').length).toBeLessThan(2)
})

test('choices marked inside the question name its buttons', () => {
  expect(row('**Should I send this follow-up to Dana now (A), or are you sending it yourself (B)?**')[0]?.[1]).toEqual([
    'A Send this follow-up to Dana now',
    'B Are you sending it yourself',
  ])
  expect(row('**Should Enter open the record\'s own page (A, recommended) or a side panel (B)?**')[0]?.[1]).toEqual([
    "A* Should Enter open the record's own page",
    'B A side panel',
  ])
})

test('choices or a recommendation after the "?" make it a question, anything else a lead-in', () => {
  expect(row('**Apply?** 1 = apply the four hunks above, 2 = apply them and also narrow the rule.')).toEqual([
    ['Apply?', ['1 apply the four hunks above', '2 apply them and also narrow the rule']],
  ])
  expect(row('**Should I have the switch built?** 1 yes, 2 no. My recommendation is yes.')[0]?.[1]).toEqual(['1 yes', '2 no'])
  expect(row('**Shall I switch off the guest network? A yes (recommended if you never use it), B no, leave it**')[0]?.[1]).toEqual([
    'A* yes',
    'B no, leave it',
  ])
  const rec = findPoints('**Raise the budget to 6 %?** (recommended: no)')
  expect(rec.map(p => [p.isYesNo, p.recommends])).toEqual([[true, 'no']])
  expect(row('**Still open: the test run?** A, my recommendation: yes, in the scratch company. B, no.')[0]?.[1]).toEqual([
    'A* yes, in the scratch company',
    'B no',
  ])
  // Still a lead-in: no choices after the "?".
  expect(findPoints('**Easy to fix?** Probably yes. The worker is checking where that icon is set.')).toEqual([])
})

test('bulleted bold questions, a bold label on the last line, and a plain last line with choices', () => {
  expect(row('- **Which name: A `setup-doctor`, B `system-setup`?**')[0]?.[1]).toEqual(['A setup-doctor', 'B system-setup'])
  expect(findPoints('Done.\n\n**Read:** should it show only what the row doesn\'t already show?').map(p => p.isYesNo)).toEqual([true])
  // Not mid-report, and not as a bullet.
  expect(findPoints('**Risk:** does this change widen it?\n\nThe rest is done.')).toEqual([])
  expect(findPoints('- **Restarted bank import:** does it still run to the end?')).toEqual([])
  expect(row('Done.\n\nRelease it to the live site (ABC-1715)? A: yes, live after one Codex review (recommended). B: not yet.')[0]?.[1]).toEqual([
    'A* yes, live after one Codex review',
    'B not yet',
  ])
  // A bare closing question on a plain line gets Yes / No that stay, unlike
  // the app's own; an open one is typed, and a question mid-reply is prose.
  expect(findPoints('Done.\n\nMerge PR 12 into main?').map(p => p.isYesNo)).toEqual([true])
  expect(row('Done.\n\nSend it as is, or change it first?')[0]?.[1]).toEqual(['A Send it as is', 'B Change it first'])
  expect(findPoints('Done.\n\nWhich page shall we tackle next?')).toEqual([])
  expect(row('Done.\n\nShould the notice also name the second account: no, keep it as is, or yes, add it?')[0]?.[1]).toEqual([
    'A No, keep it as is',
    'B Yes, add it',
  ])
  expect(findPoints('Does this change widen it?\n\nThe rest is done.')).toEqual([])
})

test('long choices: an aside in brackets goes, a version code stays', () => {
  expect(buttonText('Sidebar (my pick, the most familiar from Linear and Notion)')).toBe('Sidebar')
  expect(buttonText('A1: the amount slides left and the cancel button takes its place')).toBe('A1: the amount slides left and the…')
  expect(buttonText('Move both cards to the other account for good and close the old one')).toBe(
    'Move both cards to the other account…',
  )
})

test('a bold question or label that goes on, with lettered options under it, asks', () => {
  const repair = findPoints(
    [
      "**Waiting on you: ABC-2675, should our own payment repairs be free for the client?** It's the last undecided line on that invoice.",
      '',
      '- **A. Yes, make it free (my pick):** these were faults in our own app.',
      '',
      '- **B. No, charge it:** the client pays the full amount.',
    ].join('\n'),
  )
  expect(repair.map(p => p.ref)).toEqual(['ABC-2675'])
  expect(repair[0]?.choices).toEqual([
    { label: 'A', text: 'Yes, make it free: these were faults in our own app', isRecommended: true },
    { label: 'B', text: 'No, charge it: the client pays the full amount' },
  ])

  const approval = findPoints(
    [
      '**Should an approval of a protected change count only from a chat?** Protected means a change to money.',
      '',
      '- **A (my pick):** Yes. A press on that page then only copies your answer.',
      '',
      '- **B:** No, keep the page as it is.',
      '',
      '- **C:** Keep the click, but with your finger or face each time.',
      '',
      'The other two changes are each in their last test file.',
    ].join('\n'),
  )
  expect(approval[0]?.choices.map(c => [c.label, c.isRecommended === true])).toEqual([['A', true], ['B', false], ['C', false]])
  expect(approval[0]?.choices.map(c => buttonText(c.text))).toEqual(['Yes', 'No, keep the page as it is', 'Keep the click, but with your finger…'])

  const merge = findPoints(
    [
      "**One tap for you, not urgent, nothing is stuck: PROJECT-2725.** Shall the merge check read the open pull requests in small groups, so it can't jam again?",
      '',
      '- **A (recommended): Yes, merge the fix.** The check then asks in groups of five.',
      '- **B: No, leave it.** Merges work now, but will stop again when the list grows.',
      '',
      '**Tested on the real list, reading only:** the old way failed.',
    ].join('\n'),
  )
  expect(merge.map(p => p.ref)).toEqual(['PROJECT-2725'])
  expect(merge[0]?.choices.map(c => buttonText(c.text))).toEqual(['Yes, merge the fix', 'No, leave it'])
  expect(merge[0]?.choices[0]?.isRecommended).toBe(true)

  // Without options under it, a line that goes on stays a lead-in.
  expect(findPoints('**Do you get e-mails?** By default, no.\n\nA green run proves it.\n\nMore text.')).toEqual([])
  expect(findPoints('**Risk: ABC-12.** Does it widen the gap?\n\nMore text below.')).toEqual([])
})

// A report that lists its choices first and asks only on its last line.
const ABOVE = [
  '**Other checks:** two mails bounced this week, and none went out at night.',
  '',
  '**Your choices**',
  '',
  '- **A (recommended): Evening for all.** This ends the test, and I check on Mondays only. It needs a small settings change, and a wrong pick would cost little.',
  '',
  '- **B: Keep testing.** The check stays on Mondays and Thursdays.',
  '',
  'The full numbers are in ABC-151 (the newsletter test).',
  '',
  '**Which send time should the newsletter use from now on?**',
].join('\n')

test('an open question on the last line takes the lettered options right above it', async ($, on) => {
  const points = findPoints(ABOVE)
  expect(points.map(p => p.question)).toEqual(['Which send time should the newsletter use from now on?'])
  expect(points[0]?.choices).toEqual([
    { label: 'A', text: 'Evening for all. This ends the test, and I check on Mondays only. It needs a small settings change, and a wrong pick would cost little', isRecommended: true },
    { label: 'B', text: 'Keep testing. The check stays on Mondays and Thursdays' },
  ])
  expect(points[0]?.choices.map(c => buttonText(c.text))).toEqual(['Evening for all', 'Keep testing'])

  // Directly above, plain or bold question, three options, no mark needed.
  const direct = findPoints('Two ways to go.\n\nA. Send it now\nB. Wait for Monday\nC. Drop it\n\nWhich one do you want?\n')
  expect(direct.map(p => p.choices.map(c => c.text))).toEqual([['Send it now', 'Wait for Monday', 'Drop it']])

  // The row is drawn, and a tap sends the choice.
  const sent: string[] = []
  on('prompt.submit', (_, e) => {
    sent.push(e.text)
    return { text: e.text }
  })
  const ui = await $.ui.mount({ ...MESSAGE, requestId: 'msg-above', surface: 'desktop', props: { text: ABOVE, isFirstOfReply: true } })
  expect(await ui.find({ key: 'msg-above#Q1:B' })).toBeDefined()
  await ui.press({ key: 'msg-above#Q1:A' })
  expect(sent).toEqual(['«Which send time should the newsletter use from now on?»: A (Evening for all. This ends the test, and I check on Mondays only. It needs a small settings change, and a wrong pick would cost little)'])
  await ui.unmount()
})

test('neighbours of options above the last line get no row from them', () => {
  const none = (...lines: string[]) => expect(findPoints(lines.join('\n'))).toEqual([])
  const ask = '**Which one do you want?**'
  // A content list further up: other text, a heading or a gap in between.
  none('A. The cache was stale', 'B. The key had expired', '', 'Both are fixed.', '', '**What should I look at next?**')
  none('A. One (recommended)', 'B. Two', '', 'Some text.', '', 'More text.', '', ask)
  none('A. One (recommended)', 'B. Two', '', '## Next', '', ask)
  none('A. One', 'B. Two', '', '', ask)
  // Quotes, tables, code; numbers instead of letters; a list not from A, or A alone.
  none('> A. One', '> B. Two', '', ask)
  none('| A. One |', '| B. Two |', '', ask)
  none('```', 'A. One', 'B. Two', '```', '', ask)
  none('1. One', '2. Two', '', ask)
  none('B. Two', 'C. Three', '', ask)
  none('A. One', '', ask)
  none('A. One', 'C. Three', '', ask)
  // Answered already, or the options of a question above them.
  none('A. One (recommended)', 'B. Two', '', 'You picked B yesterday.', '', '**What should the headline say?**')
  none('Which kit?', 'A. One', 'B. Two', '', '**When should we meet?**')
  const earlier = findPoints('**Which kit?**\nA. One\nB. Two\n\n**When should we meet?**')
  expect(earlier.map(p => [p.question, p.choices.length])).toEqual([['Which kit?', 2]])
  // Only the last line reads upward, and a closed question keeps Yes and No.
  none('A. One', 'B. Two', '', ask, '', 'The rest is done.')
  expect(findPoints('A. One\nB. Two\n\nShall I start with A?').map(p => [p.isYesNo, p.choices.length])).toEqual([[true, 0]])
})
