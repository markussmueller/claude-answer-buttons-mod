// Finds the answerable points in one block of an assistant reply.
//
// The convention it reads (how chats commonly write questions):
// - a numbered line that asks, ending in "?" ("2. Send the draft today?"),
// - a question on its own bold line ("**Shall I send it?**"); never one in a
//   quote, code block, table or heading, which is text for someone else, and
//   never a line that goes on after its "?" (a lead-in answered right there),
// - either one followed, at most one blank line later, by lettered options on
//   their own lines ("A. Starter trio", "**B** Leave it", "- C: later"), or
//   numbered ones under a question that has no number of its own ("1. x"),
// - or with its choices inline, in the question after a colon ("Which name:
//   1 `x`, 2 `y`?") or on the next line ("A: Send it · B: Wait"), numbers or
//   letters in order, split by a comma, " · ", " / ", ";" or "or".
// - or with its choices right after the "?" on the same line ("**Apply?** 1
//   yes, 2 no", "**Raise it?** (recommended: yes)"): text after the "?" that
//   is no such list stays a lead-in,
// - or with its choices marked inside the question ("send it now (A), or wait
//   (B)?"), or as a plain either/or ("Send it as is, or change it first?"),
// - a bold label leading the reply's last line ("**Your call:** merge it?"),
// - a bold question or bold label that goes on after its "?" or label, with
//   lettered options A and B right under it,
// - an open question on the reply's last line ("**Which timing should we
//   use?**") with lettered options right above it, see optionsAbove.
// A choice marked "(recommended)" becomes the main button.
// A ticket id in the question line (ABC-614, XY-742, B-12) becomes the reference
// the answer carries; else the line's number, else Q1, Q2, ...

export type Choice = { label: string; text: string; isRecommended?: boolean }
export type Point = {
  id: string
  ref: string
  quote: string
  // The question alone, for the caption above its row: without the choices
  // written inline after its colon and without "(recommended)".
  question: string
  choices: Choice[]
  // False for "which/what/how ...?" and "this or that?": no Yes/No for those.
  isYesNo: boolean
  // "(recommended: no)" after the "?" makes No the main button.
  recommends?: 'no'
}

type Open = Point & { isNumbered: boolean; body: string }

// Quoted text and tables are drafts or material for someone else, never a
// question to the reader.
const QUOTED_LINE = /^\s*>/
const TABLE_LINE = /^\s*\|/
const NUMBERED = /^\s*(?:[-*]\s+)?(?:\*\*)?(\d{1,2})[.)](?:\*\*)?\s+(.+)$/
// A bullet may lead it: "- **Which name: A x, B y?**".
const BOLD_LINE = /^\s*(?:[-*]\s+)?\*\*(.+?)\*\*\s*$/
// A line that opens with a bold question and goes on after it:
// "**Apply?** 1 yes, 2 no". It asks only when what follows is its choices.
const BOLD_LED = /^\s*(?:[-*]\s+)?\*\*([^*]+?\?[^*]*?)\*\*\s+(\S.*)$/
// "**Your call, ABC-1462:** should the fix go live?" Only on the last line.
const BOLD_LABEL = /^\s*\*\*([^*?]+?):?\*\*:?\s+(\S.*)$/
// The letter needs a mark of its own: "A.", "A)", "A:", "A -", "**A**", `A`.
// "A green run proves it." is a sentence, not option A.
const OPTION =
  /^\s*(?:[-*]\s+)?(?:\*\*([A-H])[.):]?\*\*|`([A-H])`|([A-H])\s?[.):—–-])\s*[.):—–-]?\s*(?:\*\*)?(.+)$/
// The letter inside the bold with its text or an aside: "**A. Yes, send it
// (my pick):** tonight", "**A (recommended): Yes.** It then …", "**A (my
// pick):** Yes". Rewritten to "A. …" so OPTION reads it; the aside stays in
// the text, where it marks the main button.
const BOLD_OPTION = /^(\s*(?:[-*]\s+)?)\*\*([A-H])(\s?\([^)]*\))?\s?([.):])\s*/
function optionOf(line: string): RegExpExecArray | null {
  return OPTION.exec(line) ?? OPTION.exec(line.replace(BOLD_OPTION, (_m, lead, letter, aside, mark) => `${lead}${letter}${mark} **${aside ?? ''} `))
}

// Options A and B on their own lines right under line i (one blank line may
// sit before each): what makes a line that goes on after its "?" a question.
function optionsBelow(lines: string[], i: number): boolean {
  let j = i
  for (const want of ['A', 'B']) {
    j += 1
    if ((lines[j] ?? '').trim() === '') j += 1
    const o = optionOf(lines[j] ?? '')
    if ((o?.[1] ?? o?.[2] ?? o?.[3]) !== want) return false
  }
  return true
}

// The lettered options right above the reply's last line i, A first, for an
// open question that comes after its choices; [] when there are none. At most
// one blank line sits between two of them, or before the question. One plain
// sentence may stand in between, but only below a list with a "(recommended)"
// choice: that mark says it is a decision, not a list of facts. A list that
// belongs to a question above it (`taken`, or a line ending in "?") is not
// this question's, and a sentence that names a letter ("You picked A.") has
// already answered it.
function optionsAbove(lines: string[], i: number, taken: Set<number>): Choice[] {
  // The next line up with text, or -1 past a second blank line or the top.
  const up = (from: number): number => {
    const j = (lines[from - 1] ?? '').trim() === '' ? from - 2 : from - 1
    return (lines[j] ?? '').trim() === '' ? -1 : j
  }
  const letterOf = (o: RegExpExecArray | null) => o?.[1] ?? o?.[2] ?? o?.[3]
  let j = up(i)
  let hasSentence = false
  if (j >= 0 && optionOf(lines[j] ?? '') === null) {
    const between = lines[j] ?? ''
    if (!/^[\p{L}\d«"„“(]/u.test(between) || /^\d+[.)]/.test(between)) return []
    if (between.includes('?') || /(?<![\p{L}\d-])[A-H](?![\p{L}\d-])/u.test(between)) return []
    hasSentence = true
    j = up(j)
  }
  const choices: Choice[] = []
  let want = letterOf(j < 0 ? null : optionOf(lines[j] ?? ''))
  while (want !== undefined) {
    const o = j < 0 || taken.has(j) ? null : optionOf(lines[j] ?? '')
    if (o === null || letterOf(o) !== want) return []
    choices.unshift(choice(want, plain(o[4] ?? '')))
    j = up(j)
    want = want === 'A' ? undefined : String.fromCharCode(want.charCodeAt(0) - 1)
  }
  if (choices.length < 2) return []
  if (hasSentence && !choices.some(c => c.isRecommended === true)) return []
  return j >= 0 && /\?$/.test(unquoted(lines[j] ?? '').trim()) ? [] : choices
}

// A numbered option line under an unnumbered question: "1. x", "2) y", "3: z".
const NUMBERED_OPTION = /^\s*(?:[-*]\s+)?(?:\*\*)?([1-9])[.):](?:\*\*)?\s+(.+)$/
// "(recommended)", "(empfohlen)", "(my pick)", also with a reason after it:
// "(recommended if you never use it)".
const RECOMMENDED = /\s*\((?:recommended|empfohlen|my pick|my recommendation|meine Empfehlung)\b[^)]*\)/i
// A choice marked inside the question: "(A)", "(B, recommended)".
const MARK = /\s*\(([A-H])(?:,\s*(recommended|empfohlen|my pick)\b[^)]*)?\)/g
const BOARD_ID = /(?<![\w-])([A-Z]{1,10}-\d{1,6})\b/
const FENCE = /^\s*(```|~~~)/
const OPEN_WORDS =
  /^(?:which|what|when|how|where|who|whom|whose|why|welche[rsnm]?|was|wann|wie|wo|wer|warum|wieso|weshalb)\b/i

function plain(text: string): string {
  return text
    .replace(/`[^`]*`/g, m => m.slice(1, -1))
    .replace(/\*\*|__/g, '')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/\s+/g, ' ')
    .trim()
}

function unquoted(text: string): string {
  return plain(text).replace(
    /«[^»]*»|„[^“”]*[“”]|“[^”]*”|"[^"]*"/g,
    '',
  )
}

// A line asks only when it ends with its own question mark (a closing
// "(recommended)" or other bracket aside). Text after the "?" on the same line
// makes it a lead-in that is answered right there ("**Do you get e-mails?** By
// default ..."), so it asks nothing, bold or not, numbered or not. A reason
// for a real question goes on the line below. One inside a quotation («Did you
// fix it?») does not count.
function asks(text: string): boolean {
  return askOf(text) !== null
}

// Quoted spans blanked to the same length: a "?" inside «…» is not seen, and
// positions still match the plain text.
function masked(t: string): string {
  return t.replace(/«[^»]*»|„[^“”]*[“”]|“[^”]*”|"[^"]*"/g, m => ' '.repeat(m.length))
}

type Ask = { question: string; choices: Choice[]; recommends?: 'yes' | 'no' }

// What a line asks, or null for a line that asks nothing. Text after the "?"
// counts only when it is the question's choices ("1 yes, 2 no", "A x · B y")
// or its recommendation ("(recommended: yes)"); else it is a lead-in.
export function askOf(text: string): Ask | null {
  const t = plain(text)
  const m = masked(t)
  const rec = /\?\s*\(\s*(?:recommended|empfohlen|my pick)\s*:\s*(yes|no|ja|nein)\s*\)\.?$/i.exec(t)
  if (rec !== null) {
    return { question: t.slice(0, rec.index + 1), choices: [], recommends: /^n/i.test(rec[1] ?? '') ? 'no' : 'yes' }
  }
  if (/\?$/.test(m.replace(/\s*\([^)]*\)\s*$/, '').trim())) return { question: t, choices: [] }
  for (let i = m.indexOf('?'); i >= 0; i = m.indexOf('?', i + 1)) {
    const after = t.slice(i + 1).trim()
    const rec = /^\(?\s*(?:recommended|empfohlen|my pick)\s*:\s*(yes|no|ja|nein)\s*\)?\.?$/i.exec(after)
    if (rec !== null) {
      return { question: t.slice(0, i + 1), choices: [], recommends: /^n/i.test(rec[1] ?? '') ? 'no' : 'yes' }
    }
    const list = inlineList(after)
    if (list.choices.length > 0 && list.at === 0) return { question: t.slice(0, i + 1), choices: list.choices }
  }
  return null
}

// "Should I send it (A, recommended), or wait (B)?": the marks name the
// choices, the words before each mark are its text.
export function markedChoices(text: string): Choice[] {
  const t = plain(text)
  const end = masked(t).lastIndexOf('?')
  const q = end >= 0 ? t.slice(0, end) : t
  const marks = [...q.matchAll(MARK)]
  if (marks.length < 2 || marks.some((mk, i) => mk[1] !== String.fromCharCode(65 + i))) return []
  const before = q.slice(0, marks[0]?.index ?? 0)
  const colon = before.lastIndexOf(': ')
  const lead = Math.max(colon >= 0 ? colon + 2 : 0, ...[...before.matchAll(/[.!]\s+(?=[A-ZÄÖÜ«"„(])/g)].map(s => s.index + s[0].length), 0)
  let from = lead
  return marks.map(mk => {
    const text = tidy(q.slice(from, mk.index).replace(/^[\s,;]*(?:(?:or|oder)\s+)?/i, ''))
    from = (mk.index ?? 0) + mk[0].length
    const label = mk[1] as string
    return mk[2] !== undefined ? { label, text, isRecommended: true } : { label, text }
  }).filter(c => c.text !== '')
}

// "Send it as is, or change it first?": one choice per side. Only a closed
// question split by ", or"; an open one ("Which page next: X, or Y?") is
// typed, and "this or that" without a comma stays one sentence.
export function eitherOr(text: string): Choice[] {
  const t = unquoted(text)
  const upTo = t.slice(0, t.indexOf('?'))
  const asked = upTo.split(/[.!]\s+(?=[A-ZÄÖÜ«"„(])/).pop() ?? upTo
  // "(yes, or keep the mini)": the brackets hold the choices.
  const bracket = /\(([^()]*\s(?:or|oder)\s[^()]*)\)\s*$/i.exec(asked)
  const lead = bracket !== null ? (bracket[1] ?? '') : asked.replace(/^.*?:\s+(?=\S)/, '')
  // A short list after the colon, open question or not: "Which one: D2 or
  // D1?", "Where shall we start: Billing, Home, or something else?".
  if (lead !== asked && /\s(?:or|oder)\s/i.test(lead)) {
    // "no, keep it as is, or yes, add it": a bare yes or no opens a side,
    // so only ", or" splits it.
    const all = lead.split(/,\s+(?:or|oder)\s+|,\s+|\s+(?:or|oder)\s+/i).map(tidy)
    const items = all.some(p => /^(?:yes|no|ja|nein)$/i.test(p)) ? lead.split(/,\s+(?:or|oder)\s+/i).map(tidy) : all
    if (items.length >= 2 && items.length <= 6 && items.every(p => p !== '' && p.split(/\s+/).length <= 5)) {
      return items.map((p, i) => ({ label: String.fromCharCode(65 + i), text: p }))
    }
  }
  if (OPEN_WORDS.test(asked) || OPEN_WORDS.test(lead)) return []
  const parts = lead.split(/,\s+(?:or|oder)\s+/i).map(tidy)
  if (parts.length < 2 || parts.length > 4 || parts.some(p => p === '' || p.length > 160)) return []
  return parts.map((p, i) => ({ label: String.fromCharCode(65 + i), text: p }))
}

// A side of an either/or as a button reads: "should I send both drafts" ->
// "Send both drafts"; a ticket id in brackets goes, the quote keeps it.
function tidy(part: string): string {
  const t = part
    .replace(/^(?:should|shall)\s+(?:I|we|this|it)\s+/i, '')
    .replace(/\s*\((?:[A-Z]{1,10}-\d{1,6}(?:,\s*)?)+\)/g, '')
    .replace(/[\s,;:]+$/, '')
    .trim()
  return t.charAt(0).toUpperCase() + t.slice(1)
}

// "Which name: ..." and "ABC-614: which kit ...?" are both open: the open word
// may stand before the colon lead-in or right after it. Only the sentence that
// asks counts: "The law lists bodies (Art. 153c). Which basis ..., and can
// they confirm it?" opens with "Which", so it is open, compound or not.
export function isYesNo(text: string): boolean {
  const t = unquoted(text).replace(/^\d+[.)]\s*/, '')
  const upTo = t.slice(0, t.indexOf('?') + 1)
  const asked = upTo.split(/[.!]\s+(?=[A-ZÄÖÜ«"„(])/).pop() ?? upTo
  const lead = asked.replace(/^.*?:\s+(?=\S)/, '')
  const isOpen = OPEN_WORDS.test(asked) || OPEN_WORDS.test(lead)
  return !isOpen && !/\s(?:or|oder)\s/i.test(asked)
}

function choice(label: string, raw: string): Choice {
  const text = raw
    .replace(/[\s?.:,;·/]+$/, '')
    .replace(RECOMMENDED, '')
    .replace(/^[\s:=–—-]+/, '')
    .replace(/^(?:my recommendation|recommended|empfohlen)\s*:\s*/i, '')
    .trim()
  return RECOMMENDED.test(raw) || /^[\s:=–—-]*(?:my recommendation|recommended|empfohlen)\s*:/i.test(raw)
    ? { label, text, isRecommended: true }
    : { label, text }
}

// Choices written in one line: "1 `x`, 2 `y`", "A: x · B: y", "1) x or 2) y".
// The first must open the line or follow a colon; the rest must follow a
// separator in order (2 after 1, B after A). Fewer than two is no list.
export function inlineChoices(line: string): Choice[] {
  return inlineList(plain(line)).choices
}

// The list and where it starts in the plain line: at the colon before its
// first choice, or 0 when the line is the list.
function inlineList(t: string): { choices: Choice[]; at: number } {
  const none = { choices: [], at: t.length }
  // A choice's mark: "1.", "A)", "A:", "1 =", "A,", or a plain space.
  const first = /(?:^|:\s+)(?:\*\*)?([1A])(?:\*\*)?(?:[.):=,]\s*|\s+=?\s*)(?=\S)/.exec(t)
  if (first === null) return none
  const isDigit = first[1] === '1'
  const labels: string[] = [first[1] as string]
  const starts: number[] = [first.index + first[0].length]
  const ends: number[] = []
  for (;;) {
    const n = labels.length
    const next = isDigit ? String(n + 1) : String.fromCharCode(65 + n)
    if (n >= 9) break
    const sep = new RegExp(
      `\\s*(?:,|;|\\.|\\s·|\\s/|\\s(?:or|oder))\\s+(?:(?:or|oder)\\s+)?${next}(?:[.):=,]\\s*|\\s+=?\\s*)(?=\\S)`,
      'g',
    )
    sep.lastIndex = starts[n - 1] as number
    const m = sep.exec(t)
    if (m === null) break
    ends.push(m.index)
    labels.push(next)
    starts.push(m.index + m[0].length)
  }
  if (labels.length < 2) return none
  ends.push(t.length)
  // The last choice ends with its sentence: "2 no. My pick is 1." -> "no".
  const last = t.slice(starts[starts.length - 1]).replace(/[.!]\s+(?=[A-ZÄÖÜ]).*$/, '')
  ends[ends.length - 1] = (starts[starts.length - 1] as number) + last.length
  const choices = labels.map((label, i) => choice(label, t.slice(starts[i], ends[i])))
  // "1, 2 and 3 are done" is a count, not a list.
  if (choices.some(c => !/\p{L}|\d/u.test(c.text))) return none
  return { choices, at: first.index }
}

// "Set the limit: 1 yes (recommended), 2 not now?" -> "Set the limit".
// A line that is all choices keeps its words.
export function questionOf(body: string): string {
  const t = plain(body)
  const asked = t
    .slice(0, inlineList(t).at)
    .replace(new RegExp(RECOMMENDED.source, 'gi'), '')
    .replace(/[\s:]+$/, '')
  return asked === '' ? t : asked
}

export function shorten(text: string, max: number): string {
  const t = plain(text)
  return t.length <= max ? t : `${t.slice(0, max - 1).trimEnd()}…`
}

// A choice's button text, at most `max` characters. A longer choice written
// as "label: what it changes" shows its label ("Yes, and delete"), when the
// label fits and says something (two words or six characters); else it is
// cut at a word, never mid-word. The answer still sends the whole choice.
export const BUTTON_MAX = 40
export function buttonText(text: string, max = BUTTON_MAX): string {
  const t = plain(text)
  if (t.length <= max) return t
  const colon = t.indexOf(':')
  const head = colon > 0 ? t.slice(0, colon).trim() : ''
  if (head !== '' && head.length <= max && (/\s/.test(head) || head.length >= 6)) return head
  // A version code before the colon ("A1: the amount slides left …") keeps
  // the code and shortens the rest.
  if (/^[A-Z]\d{1,2}$/.test(head)) return `${head}: ${buttonText(t.slice(colon + 1), max - head.length - 2)}`
  // A first sentence that fits and says something: "Yes, merge the fix. The
  // check then asks …" -> "Yes, merge the fix"; a bare "Yes." or "No." too.
  const sentence = /[.!]\s+(?=[A-ZÄÖÜ])/.exec(t)
  const opener = sentence !== null ? t.slice(0, sentence.index) : ''
  if (opener !== '' && opener.length <= max && (/\s/.test(opener) || opener.length >= 6 || /^(?:yes|no|ja|nein)$/i.test(opener))) {
    return opener
  }
  // An aside in brackets or after a dash goes first: "Sidebar (my pick, …)".
  const aside = /\s(?:\(|[–—]\s)/.exec(t)
  if (aside !== null && aside.index >= 6 && aside.index <= max) return t.slice(0, aside.index)
  const cut = t.slice(0, max - 1)
  const space = cut.lastIndexOf(' ')
  const words = (space > max / 2 ? cut.slice(0, space) : cut).replace(/[\s,;:·/–—-]+$/, '')
  return `${words}…`
}

export function findPoints(markdown: string): Point[] {
  const points: Point[] = []
  let inFence = false
  let open: Open | undefined
  let blanks = 0
  let unnumbered = 0
  // Lines read as the options of a question above them.
  const taken = new Set<number>()

  const close = () => {
    // A row needs something to tap: written choices, or Yes / No for a
    // closed question. An open question without choices is answered by
    // typing, so a list of them (a report's open points) draws nothing.
    // An either/or with no options under it gets one button per side.
    // Not in a numbered list: those are often open points for someone else
    // ("2. **Store it:** may the practice keep it, or only print it?").
    if (open !== undefined && open.choices.length === 0 && !open.isYesNo && !open.isNumbered) {
      open.choices = eitherOr(open.body)
    }
    if (open !== undefined && (open.choices.length > 0 || open.isYesNo)) {
      const { isNumbered: _n, body: _b, ...point } = open
      points.push(point)
    }
    open = undefined
  }

  const lines = markdown.split('\n')
  let lastLine = lines.length - 1
  while (lastLine > 0 && (lines[lastLine] ?? '').trim() === '') lastLine -= 1
  for (const [i, raw] of lines.entries()) {
    if (FENCE.test(raw)) {
      inFence = !inFence
      close()
      continue
    }
    if (inFence) continue
    if (QUOTED_LINE.test(raw) || TABLE_LINE.test(raw)) {
      close()
      blanks = 0
      continue
    }
    const line = raw

    if (line.trim() === '') {
      blanks += 1
      // One blank line may sit between a question and its options; more ends it.
      if (blanks > 1) close()
      continue
    }
    blanks = 0

    if (open !== undefined) {
      // A whole list on the line under the question: "A: x · B: y · C: z".
      if (open.choices.length === 0) {
        const inline = inlineChoices(line)
        if (inline.length > 0) {
          open.choices = inline
          close()
          continue
        }
      }
      const n = open.choices.length
      const isDigits = n > 0 && /^\d$/.test(open.choices[0]?.label ?? '')
      const option = isDigits ? null : optionOf(line)
      const label = option?.[1] ?? option?.[2] ?? option?.[3]
      // Options run A, B, C in order; one blank line between them is fine
      // (a loose list), text that is no option ends them.
      if (option !== null && label === String.fromCharCode(65 + n)) {
        open.choices.push(choice(label, plain(option[4] ?? '')))
        taken.add(i)
        continue
      }
      // Numbered options only under a question without its own number, and
      // only lines that do not ask themselves.
      const numbered = open.isNumbered || (n > 0 && !isDigits) ? null : NUMBERED_OPTION.exec(line)
      if (numbered !== null && numbered[1] === String(n + 1) && !asks(numbered[2] ?? '')) {
        open.choices.push(choice(numbered[1], plain(numbered[2] ?? '')))
        continue
      }
      close()
    }

    const numbered = NUMBERED.exec(line)
    const bold = numbered === null ? BOLD_LINE.exec(line) : null
    const led = numbered === null && bold === null ? BOLD_LED.exec(line) : null
    // A bold label asks only on the reply's last line, not bulleted: inside a
    // report "**Risk:** does it widen the gap?" is a point for the reader.
    // Or anywhere, like a bold question that goes on after its "?", when
    // options A and B stand right under it: "**Send it tonight?** It goes to
    // …" or "**One tap for you: ABC-12.** Shall it …?" above "- **A. Yes**".
    const mayLabel = numbered === null && bold === null && led === null && !/^\s*[-*]\s/.test(line)
    const hasOptions = (led !== null || mayLabel) && optionsBelow(lines, i)
    const label = mayLabel && (i === lastLine || hasOptions) ? BOLD_LABEL.exec(line) : null
    const body =
      numbered?.[2] ?? bold?.[1] ?? (led !== null ? `${led[1]} ${led[2]}` : undefined) ??
      (label !== null ? `${(label[1] ?? '').replace(/[\s.,;:]+$/, '')}: ${label[2]}` : undefined)
    let ask = body === undefined ? null : askOf(body)
    if (ask === null && led !== null && hasOptions) ask = askOf(led[1] ?? '')
    // A plain last line asks too ("Merge PR 63 into main?"): the app's own
    // buttons for a closing question vanish with the next reply, these stay,
    // so a missed one can still be answered by scrolling up (21 Dec
    // 2026). An open one ("Which page next?") still gets no row.
    if (ask === null && body === undefined && i === lastLine && !/^\s*(?:[-*>|#]|\d+[.)])/.test(line)) {
      ask = askOf(line)
    }
    if (ask !== null) {
      const id = numbered?.[1] ?? `Q${++unnumbered}`
      const q = ask.question
      const marked = ask.choices.length > 0 ? [] : markedChoices(q)
      const choices = ask.choices.length > 0 ? ask.choices : marked.length > 0 ? marked : inlineChoices(q)
      open = {
        id,
        ref: BOARD_ID.exec(q)?.[1] ?? id,
        quote: shorten(q, 90),
        question: questionOf(q).replace(MARK, ''),
        choices,
        isYesNo: isYesNo(q),
        ...(ask.recommends === 'no' ? { recommends: 'no' as const } : {}),
        isNumbered: numbered !== null,
        body: q,
      }
      // An open question that closes the reply may have its options above it.
      if (i === lastLine && numbered === null && choices.length === 0 && !open.isYesNo && eitherOr(q).length === 0) {
        open.choices = optionsAbove(lines, i, taken)
      }
      // Its choices are known already: nothing below belongs to it.
      if (open.choices.length > 0) close()
    }
  }
  close()

  // Two lists in one block can both start at 1: keep both, as 1 and 1b.
  const seen = new Map<string, number>()
  return points.map(p => {
    const n = (seen.get(p.id) ?? 0) + 1
    seen.set(p.id, n)
    if (n === 1) return p
    const id = `${p.id}${String.fromCharCode(96 + n)}`
    return { ...p, id, ref: p.ref === p.id ? id : p.ref }
  })
}

function isBare(point: Point): boolean {
  return point.ref === point.id && /^Q\d+$/.test(point.id)
}

// The label in front of a row: the question's number as the reply shows it
// (a ticket id still goes out with the answer); none for a question without one.
export function rowTag(point: Point): string {
  return /^Q\d+$/.test(point.id) ? '' : point.id
}

// The message one tap sends: what it answers, then the answer.
export function answerText(point: Point, answer: string): string {
  const what = isBare(point)
    ? `«${point.quote}»`
    : `${point.ref} «${point.quote}»`
  return `${what}: ${answer}`
}

export function replyDraft(point: Point): string {
  return `${answerText(point, '').trimEnd()} `
}
