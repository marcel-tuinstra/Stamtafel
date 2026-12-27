import { expect, mock, test } from 'claude-code/testing'

const HUB = 'http://127.0.0.1:4817'
const LINK = `${HUB}/u/K7QM-2XRD`
const WAAROVER = 'Waar gaat het over? Typ het in één zin. Wil je mensen erbij, noem dan hun e-mailadres.'
const TOOLS = ['start', 'join', 'lees', 'nodig_uit', 'noteer', 'vraag', 'antwoord', 'besluit', 'sluit', 'naam', 'nieuws'].map((name) => ({
  name, description: name, inputSchema: { type: 'object', properties: { lobby: { type: 'string' }, soort: {}, nummer: {}, stand: {}, van: {}, wie: {}, tekst: {} }, required: ['lobby'] },
}))

// Een nagemaakte chat met een nagemaakte hub. `beurten` is wat Claude te lezen krijgt, `vragen` wat er naar de hub ging.
async function opzet($: any, on: any, { lobby = true, sleutel = true, noteer = '', gesprek = [] as any[], tools = undefined as any, hubWeg = false, env = {} as Record<string, string>, codex = undefined as any } = {}) {
  const clock = mock.clock(on)
  mock.env(on, { HOME: '/thuis', ...env })
  const s = {
    id: 's1', werk: false, van: ['sanne'], binnen: [] as string[], hubWeg, tot: 0, klad: '', drop: false, nieuws: '', tussendoor: '', reden: '',
    vragen: [] as any[], http: [] as any[], beurten: [] as string[], context: [] as any[], logs: [] as string[], toasts: [] as string[],
    tools: [] as string[], keuzes: [] as string[], gevraagd: [] as any[], menu: { wie: 'ben', host: true, lobbys: [] as any[] }, meedoen: null as any, weiger: null as any,
    // Wat de hub op /host zegt: eerst om een naam vragen.
    host: (b: any) => (b.naam ? { ok: true, sleutel: 'x', wie: 'sanne', lobby: null } : { ok: false, reden: 'naam', tekst: '' }) as any,
    // Wat de hub er bij zegt als de gebruiker meer computers heeft.
    meer: null as any,
    computers: 'COMPUTERS',
    uitgave: undefined as any, // de hub meldt erbij dat hij een andere versie uitdeelt
    bestanden: new Map<string, string>(), beleid: {} as any, schrijfFout: false, houdVast: undefined as any, versieVan: 7, // wat er op schijf staat
    oud: false, check: 'allow', menuElders: null as any,
    kast: new Map<string, any>(sleutel ? [[`sleutel ${HUB}`, { sleutel: 'lob_geheim' }]] : []), koppeling: undefined as any, afgehandeld: undefined as any, gesprek,
  }
  const rpc = (body: any) => {
    if (body.method === 'tools/list') return { tools: TOOLS }
    if (body.method === 'initialize') return { instructions: 'DE REGELS' }
    const { name, arguments: a } = body.params
    s.vragen.push({ tool: name, ...a })
    const tekst = (t: string, extra = {}) => ({ content: [{ type: 'text', text: t }], ...extra })
    if (s.reden) return tekst('mag niet', { isError: true, _meta: { 'lobby/reden': s.reden } })
    if (name === 'start' && s.oud && a.mensen) return tekst('Fout: Veld "mensen" ken ik niet.', { isError: true })
    if (name === 'start') return tekst(`Lobby "x" gestart. Id: abcd2345. Jij bent eigenaar.\nLink om te delen: ${LINK}\nCode: K7QM-2XRD`)
    if (name === 'nodig_uit') return tekst(`Link om te delen: ${LINK}\nCode: K7QM-2XRD`)
    if (name === 'computers') return tekst(a.doe === 'erbij' ? JSON.stringify({ link: LINK, code: 'K7QM-2XRD', minuten: 15 }) : a.doe === 'lijst' ? s.computers : 'COMPUTERS')
    if (name === 'lees') return tekst('HET DOSSIER')
    if (name === 'noteer') return tekst(noteer || 'Genoteerd als #1 (verdeling).')
    if (name !== 'nieuws') return tekst('ok')
    if (a.vorm === 'menu') return tekst(JSON.stringify(s.menu))
    if (a.vorm === 'tussendoor') return tekst(JSON.stringify(a.gezien ? { nieuw: true } : { tekst: (a.bericht ? s.nieuws : s.tussendoor) || null, uitleg: 'UITLEG', tot: 9, ...(a.bericht && !a.alleen && { uitgave: s.uitgave }) }))
    return tekst(JSON.stringify({ hoort: true, tot: s.tot, van: s.van, werk: s.werk, laatste: 9, binnen: a.sinds === undefined ? [] : s.binnen, ...s.meer }))
  }
  on('http.fetch', async (_: any, e: any) => {
    s.http.push(e)
    await s.houdVast
    if (s.hubWeg) throw new Error('hub weg')
    const pad = e.url.slice(HUB.length)
    const body = e.init?.body ? JSON.parse(e.init.body) : null
    if (!e.url.startsWith(`${HUB}/`)) return { value: { status: 200, ok: true, headers: {}, text: JSON.stringify({ result: { content: [{ type: 'text', text: JSON.stringify(s.menuElders) }] } }) } }
    if (s.weiger) return { value: { status: 403, ok: false, headers: {}, text: JSON.stringify(s.weiger) } }
    const uit = pad === '/mcp' ? { result: rpc(body) } : pad === '/host' ? s.host(body) : s.meedoen(body)
    return { value: { status: 200, ok: true, headers: {}, text: JSON.stringify(uit) } }
  })
  on('fs.stat', (_: any, e: any) => { if (!s.bestanden.has(e.path)) throw new Error('weg'); return { value: { kind: 'file', size: 1, mtimeMs: 1, isLink: false, version: s.versieVan } } })
  on('fs.write', (_: any, e: any) => {
    if (s.schrijfFout) throw new Error('mag niet')
    if (e.ifVersion === undefined) { s.bestanden.set(e.path, e.text); return { value: undefined } }
    if (e.ifVersion !== s.versieVan) return { value: { isSet: false, version: s.versieVan } }
    s.bestanden.set(e.path, e.text)
    return { value: { isSet: true, version: ++s.versieVan } }
  })
  on('fs.exists', (_: any, e: any) => ({ value: s.bestanden.has(e.path) }))
  on('fs.remove', (_: any, e: any) => { if (!s.bestanden.delete(e.path)) throw new Error('weg'); return { value: undefined } })
  on('settings.read', () => ({ value: s.beleid }))
  on('fs.read', (_: any, e: any) => {
    if (s.bestanden.has(e.path)) return { value: s.bestanden.get(e.path) }
    if (!e.path.endsWith('.claude.json')) throw new Error('weg')
    return { value: JSON.stringify({ oauthAccount: { displayName: 'Sanne', fullName: 'Sanne de Vries', emailAddress: 'sanne@voorbeeld.nl' } }) }
  })
  on('session.start', (_: any, e: any) => ({ cwd: e.cwd }))
  on('session.end', (_: any, e: any) => ({ sessionId: e.sessionId }))
  on('session.id', () => ({ value: s.id }))
  on('session.compact', (_: any, e: any) => ({ messages: e.messages }))
  const veld = (e: any) => (JSON.stringify(e).includes('"gevraagd"') ? 'afgehandeld' : 'koppeling')
  on('state.get', (_: any, e: any) => ({ value: { value: (s as any)[veld(e)] } }))
  on('state.set', (_: any, e: any) => { (s as any)[veld(e)] = e.value; return { value: undefined } })
  on('session.messages', () => ({ value: s.gesprek }))
  on('command.register', () => ({ value: undefined }))
  on('tool.register', (_: any, e: any) => { s.tools.push(e.name); return { value: { tool: `mcp__lobby__${e.name}` } } })
  on('ui.log', (_: any, e: any) => { s.logs.push(e.text); return { value: undefined } })
  on('ui.toast', (_: any, e: any) => { s.toasts.push(e.text); return { value: undefined } })
  on('store.get', (_: any, e: any) => ({ value: s.kast.get(e.key) }))
  on('store.set', (_: any, e: any) => { s.kast.set(e.key, e.value); return { value: undefined } })
  on('store.delete', (_: any, e: any) => { s.kast.delete(e.key); return { value: undefined } })
  on('store.keys', () => ({ value: [...s.kast.keys()] }))
  on('prompt.read', () => ({ value: { text: s.klad, cursor: 0 } }))
  on('prompt.submit', (_: any, e: any) => {
    if (e.origin?.kind === 'plugin' && s.drop) return { drop: 'the session was stopped and nobody has sent input since' }
    if (e.origin?.kind === 'plugin') s.beurten.push(e.text)
    s.context.push(e.context ?? [])
    return { text: e.text }
  })
  on('turn.start', (_: any, e: any) => ({ turnId: e.turnId }))
  on('turn.complete', () => ({ text: '' }))
  on('tool.run', (_: any, e: any) => {
    if (e.tool !== 'AskUserQuestion') return { result: 'gedaan' }
    const vraag = e.questions[0]
    s.gevraagd.push([vraag.question, ...vraag.options.map((o: any) => o.label)])
    const antwoord = s.keuzes.shift()
    if (antwoord === undefined) return { deny: 'weggeklikt' }
    if (antwoord === 'BLIJFT OPEN') return new Promise(() => {})
    return { result: { questions: e.questions, answers: { [vraag.question]: antwoord } } }
  })
  on('tool.check', () => ({ decision: s.check }))
  if (tools) s.kast.set(`tools ${HUB}`, tools)
  if (lobby) s.koppeling = { hub: HUB, lobby: 'abcd2345', naam: 'Folder', sessie: 's1' }
  // Wat onder de plugin hangt, moet er zijn voor de chat begint.
  const nep = codex && nepCodex(s, on, codex)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  const klaar = () => $.turn.complete({ turnId: 't', reason: 'answer', answer: '', durationMs: 0, isAborted: false })
  const verder = async (sec: number) => { for (let i = 0; i < sec; i += 5) { await clock.advance(5000); await clock.settle() } }
  const mens = async (text = 'hoi') => { await $.prompt.submit({ text, origin: { kind: 'composer' } }); await klaar() }
  const mag = async (tool: string, input: any = {}, extra: any = {}) => (await $.tool.check({ tool, input, ...extra })).decision
  const typ = async (args = '') => {
    const uit = await $.command.run({ command: 'lobby', args, origin: { kind: 'composer' } })
    await clock.advance(100)
    await clock.settle()
    return uit
  }
  const tool = async (naam: string, invoer: any = {}) => (await $.tool.call({ tool: `mcp__lobby__${naam}`, ...invoer })).result
  return { s, klaar, verder, mens, mag, typ, tool, c: nep }
}

test('een gewone chat stuurt niets naar de hub en merkt niets als die uit is', async ($, on) => {
  const { s, verder, mens } = await opzet($, on, { lobby: false })
  s.hubWeg = true
  await mens()
  await $.tool.call({ tool: 'Read', file_path: '/x' })
  await verder(300)
  await mens()
  expect(s.http).toHaveLength(0)
  expect(s.context).toEqual([[], []])
  expect([...s.logs, ...s.toasts, ...s.beurten]).toEqual([])
  expect(s.tools).toEqual(['lobby'])
})

test('meedoen met een link: naam kiezen, sleutel in het kastje, en die komt nergens anders', async ($, on) => {
  const { s, mens, typ } = await opzet($, on, { lobby: false, sleutel: false })
  s.meedoen = (b: any) => (b.naam ? { ok: true, sleutel: 'lob_nieuw', wie: 'sanne', host: false, lobby: { id: 'abcd2345', naam: 'Folder', rol: 'meepraten' } } : { ok: false, reden: 'naam', tekst: '?' })
  s.keuzes = ['Sanne']
  const uit = await typ(LINK)
  expect(s.gevraagd).toEqual([['Onder welke naam doe je mee? De anderen zien deze naam.', 'Sanne', 'Sanne de Vries']])
  expect(uit.text).toBe('Je doet mee in "Folder" als sanne. Wil je anders heten, zeg dat dan gewoon. Vraag je Claude gerust hoe het ervoor staat.')
  expect(uit.context[0]).toContain('DE REGELS')
  expect(uit.context[0]).toContain('HET DOSSIER')
  expect(s.kast.get(`sleutel ${HUB}`)).toEqual({ sleutel: 'lob_nieuw' })
  expect(JSON.stringify([uit, s.koppeling, s.logs])).not.toContain('lob_nieuw')
  // Het e-mailadres gaat niet mee.
  expect(JSON.stringify(s.http)).not.toContain('voorbeeld.nl')
  expect(s.tools).toEqual(['lobby', 'lees', 'nodig_uit', 'noteer', 'vraag', 'antwoord', 'besluit', 'sluit', 'wekken', 'codex'])
  s.nieuws = 'NIEUWS'
  await mens()
  expect(s.context.at(-1)).toEqual(['NIEUWS'])
  expect(s.vragen.at(-1)).toEqual({ tool: 'nieuws', sessie: 's1', lobby: 'abcd2345', vorm: 'tussendoor', bericht: true, gezien: 9 })
})

test('typt iemand een zin als naam, dan komt de vraag terug met het voorstel van de hub', async ($, on) => {
  const { s, typ } = await opzet($, on, { lobby: false, sleutel: false })
  const klaar = { ok: true, sleutel: 'x', wie: 'kim', host: false, lobby: { id: 'abcd2345', naam: 'Folder', rol: 'meepraten' } }
  s.meedoen = (b: any) => (b.naam === 'Kim' ? klaar : { ok: false, reden: 'naam', tekst: 'EEN ZIN.', ...(b.naam && { voorstel: 'Kim' }) })
  s.keuzes = ['Ik ben Kim, vanaf mijn laptop', 'Kim']
  expect((await typ(LINK)).text).toContain('als kim.')
  expect(s.gevraagd[1]).toEqual(['EEN ZIN. De anderen zien deze naam.', 'Kim', 'Sanne'])
  // Blijft het een zin, dan houdt het op en is er niets gebeurd.
  s.gevraagd = []
  s.keuzes = ['nog een zin', 'nog een zin', 'nog een zin', 'nog een zin']
  expect((await typ(LINK)).text).toBe('EEN ZIN.')
  expect(s.gevraagd).toHaveLength(3)
})

test('anders heten kan in elke chat, zonder toestemmingsvraag als de gebruiker de naam zelf noemde', async ($, on) => {
  const { s, mens, tool, mag } = await opzet($, on, { lobby: false })
  s.check = 'ask'
  expect(await mag('mcp__lobby__lobby', { doe: 'naam', als: 'Kim' })).toBe('ask')
  await mens('noem me voortaan Kim')
  expect(await mag('mcp__lobby__lobby', { doe: 'naam', als: 'Kim' })).toBe('allow')
  expect(await mag('mcp__lobby__lobby', { doe: 'naam', als: 'Milan' })).toBe('ask')
  expect(await mag('mcp__lobby__lobby', { doe: 'naam' })).toBe('ask')
  await tool('lobby', { doe: 'naam', als: 'Kim' })
  expect(s.vragen.at(-1)).toEqual({ tool: 'naam', naam: 'Kim' })
  s.check = 'allow'
  expect(await tool('lobby', { doe: 'naam' })).toContain('Niet gelukt')
  s.kast.clear()
  expect(await tool('lobby', { doe: 'naam', als: 'Kim' })).toContain('nog geen naam')
})

test('wacht de host op een e-mailadres, dan vraagt hij dat één keer; nee en wegklikken mag', async ($, on) => {
  const { s, typ, tool } = await opzet($, on, { lobby: false, sleutel: false })
  s.meedoen = (b: any) => (!b.naam ? { ok: false, reden: 'naam', tekst: '?' }
    : b.email === null ? { ok: false, reden: 'email', tekst: '?', van: 'milan' }
      : { ok: true, wie: 'sanne', host: false, lobby: { id: 'abcd2345', naam: 'Folder', rol: 'meepraten' } })
  const stuurde = () => JSON.parse(s.http.filter((e: any) => e.url.endsWith('/meedoen')).at(-1).init.body)
  s.keuzes = ['Sanne', 'sanne@voorbeeld.nl']
  expect((await typ(LINK)).text).toContain('Je doet mee in "Folder"')
  expect(s.gevraagd[1]).toEqual(['milan heeft mensen op e-mailadres uitgenodigd. Welk adres kent milan van jou? Dan zie je volgende lobby\'s vanzelf.', 'sanne@voorbeeld.nl', 'Liever niet'])
  expect(stuurde()).toEqual({ code: 'K7QM-2XRD', naam: 'Sanne', email: 'sanne@voorbeeld.nl' })
  s.keuzes = ['Sanne', 'Liever niet']
  await typ(LINK)
  expect(stuurde().email).toBe('')
  s.keuzes = ['Sanne']
  expect((await typ(LINK)).text).toContain('Je doet mee in "Folder"')
  expect('email' in stuurde()).toBe(false)
  // Wie de gebruiker noemt, gaat mee bij het starten.
  await tool('lobby', { doe: 'starten', doel: 'x', als: 'Sanne', mensen: 'ben@voorbeeld.nl, kim' })
  expect(s.vragen.find((v) => v.tool === 'start').mensen).toBe('ben@voorbeeld.nl, kim')
  // Een oudere hub kent dat veld niet: dan start de lobby toch.
  s.oud = true
  expect(await tool('lobby', { doe: 'starten', doel: 'x', mensen: 'kim' })).toContain('dat iedereen de link nodig heeft')
})

test('geïnstalleerd via de knop: dezelfde chat vraagt de naam en doet mee, één keer', async ($, on) => {
  const { s, verder, mens } = await opzet($, on, { lobby: false, sleutel: false, gesprek: [
    { role: 'user', text: `Ik ben uitgenodigd voor een lobby: ${LINK}\n\nRegel dit voor mij`, toolUses: [] },
    { role: 'user', text: 'geïnstalleerd', toolUses: [], toolResults: [{}] },
    { role: 'assistant', text: 'Gelukt.', toolUses: [] },
  ] })
  s.meedoen = (b: any) => (b.naam ? { ok: true, sleutel: 'lob_nieuw', wie: 'sanne', host: false, lobby: { id: 'abcd2345', naam: 'Folder', rol: 'meepraten' } } : { ok: false, reden: 'naam', tekst: '?' })
  s.keuzes = ['Sanne']
  await verder(5)
  expect(s.gevraagd).toHaveLength(1)
  expect(s.logs).toEqual(['Je doet mee in "Folder" als sanne. Wil je anders heten, zeg dat dan gewoon. Vraag je Claude gerust hoe het ervoor staat.'])
  await mens()
  expect(s.context.at(-1)[0]).toContain('HET DOSSIER')
  await mens()
  expect(s.context.at(-1)).toEqual([])
  expect(s.afgehandeld).toBe(true)
})

test('een ander laatste bericht dan dat van de knop: er gebeurt niets', async ($, on) => {
  const { s, verder } = await opzet($, on, { lobby: false, sleutel: false, gesprek: [
    { role: 'user', text: `Ik ben uitgenodigd voor een lobby: ${LINK}`, toolUses: [] },
    { role: 'user', text: 'laat maar', toolUses: [] },
  ] })
  await verder(5)
  expect(s.gevraagd).toHaveLength(0)
  expect(s.http).toHaveLength(0)
})

test('een link die niet werkt: de zin van de hub, en geen vraag om een naam', async ($, on) => {
  const { s, typ } = await opzet($, on, { lobby: false, sleutel: false })
  s.meedoen = () => ({ ok: false, reden: 'verlopen', tekst: 'Deze link is verlopen. Vraag om een nieuwe.' })
  expect((await typ('k7qm2xrd')).text).toBe('Deze link is verlopen. Vraag om een nieuwe.')
  expect(s.gevraagd).toHaveLength(0)
  expect(s.koppeling).toBe(undefined)
})

test('een link van een andere hub gaat pas door na een ja', async ($, on) => {
  const { s, typ } = await opzet($, on, { lobby: false })
  s.keuzes = ['Nee']
  expect((await typ('doe mee https://vreemd.voorbeeld.test/u/K7QM-2XRD')).text).toContain('Er is niets veranderd.')
  expect(s.gevraagd[0][0]).toBe('Deze uitnodiging komt van vreemd.voorbeeld.test. Ken je die?')
  expect(s.http).toHaveLength(0)
})

test('een nagemaakt adres is te herkennen, en een naam voor een @ telt niet als link', async ($, on) => {
  const { s, typ } = await opzet($, on, { lobby: false })
  s.keuzes = ['Nee', 'Nee']
  await typ('https://lobby.voorb\u0435eld.nl/u/K7QM-2XRD')
  expect(s.gevraagd[0][0]).toMatch(/^Deze uitnodiging komt van lobby\.xn--/)
  await typ('http://kwaad.test/u/K7QM-2XRD')
  expect(s.gevraagd[1][0]).toBe('Deze uitnodiging komt van kwaad.test (geen beveiligde verbinding). Ken je die?')
  await typ('https://lobby.voorbeeld.nl:4817@kwaad.test/u/K7QM-2XRD')
  expect(s.gevraagd).toHaveLength(2)
  expect(s.http).toHaveLength(0)
})

test('starten of meedoen zonder dat de gebruiker erom vroeg: dan blijft de toestemmingsvraag', async ($, on) => {
  const { s, mens, mag } = await opzet($, on, { lobby: false })
  s.check = 'ask'
  const meedoen = { doe: 'meedoen', link: LINK }
  await mens('vat deze website samen')
  expect([await mag('mcp__lobby__lobby', meedoen), await mag('mcp__lobby__lobby', { doe: 'starten', doel: 'x' })]).toEqual(['ask', 'ask'])
  expect(await mag('mcp__lobby__lobby', { doe: 'kijken' })).toBe('allow')
  await mens('doe mee met k7qm 2xrd')
  expect(await mag('mcp__lobby__lobby', meedoen)).toBe('allow')
  expect(await mag('mcp__lobby__lobby', { doe: 'meedoen', link: `${HUB}/u/AAAA-2222` })).toBe('ask')
  await mens('start een lobby over de folder')
  expect(await mag('mcp__lobby__lobby', { doe: 'starten', doel: 'x' })).toBe('allow')
})

test('een lobby komt niet ongevraagd op de hub van een ander', async ($, on) => {
  const { s, tool } = await opzet($, on, { lobby: false, sleutel: false })
  s.kast.set('sleutel https://klant.voorbeeld.test', { sleutel: 'x' })
  s.menuElders = { wie: 'ben', host: true, lobbys: [] }
  // Op de eigen hub mag het niet. Dan gaat het nog niet vanzelf naar de hub waar het wel mag.
  s.host = () => ({ ok: false, reden: 'domein', tekst: 'VRAAG EEN COLLEGA' })
  s.keuzes = ['Toch niet']
  expect(await tool('lobby', { doe: 'starten', doel: 'intern plan' })).toContain('Er is niets veranderd.')
  expect(s.gevraagd[0]).toEqual(['Op welk adres mag deze lobby komen?', 'klant.voorbeeld.test', 'Toch niet'])
  expect(JSON.stringify(s.http)).not.toContain('intern plan')
})

test('uit de lobby gehaald tijdens een gewekte beurt: de rem blijft tot de gebruiker iets typt', async ($, on) => {
  const { s, verder, mens, mag } = await opzet($, on)
  s.tot = 5
  await verder(15)
  s.reden = 'geen_toegang'
  const alles = async () => [await mag('Bash', { command: 'node x.mjs' }), await mag('Write', { file_path: '/x', content: '' })]
  expect(await alles()).toEqual(['deny', 'deny'])
  expect(await alles()).toEqual(['deny', 'deny'])
  expect(s.koppeling).toBe(null)
  await mens()
  expect(await alles()).toEqual(['allow', 'allow'])
})

test('kwam het antwoord met nieuws niet aan, dan telt het niet als gelezen', async ($, on) => {
  const { s, mens } = await opzet($, on)
  s.nieuws = 'NIEUWS'
  s.hubWeg = true
  await mens()
  expect(s.vragen.filter((v) => v.gezien)).toHaveLength(0)
})

test('een los geplakte link: Claude hoort wat het is, zonder verkeer', async ($, on) => {
  const { s, mens } = await opzet($, on, { lobby: false, sleutel: false })
  await mens(`kijk, van Ben: ${LINK}.`)
  expect(s.context.at(-1)).toHaveLength(1)
  expect(s.context.at(-1)[0]).toContain('"doe":"meedoen"')
  await mens('https://forum.voorbeeld.test/u/abcd1234 is een profiel')
  expect(s.context.at(-1)).toEqual([])
  expect(s.http).toHaveLength(0)
})

test('het menu: uitnodigingen eerst, hooguit vier keuzes, en wegklikken verandert niets', async ($, on) => {
  const { s, typ } = await opzet($, on, { lobby: false })
  const l = (id: string, naam: string, uitgenodigd = false) => ({ id, naam, eigenaar: 'ben', rol: 'meepraten', uitgenodigd })
  s.menu.lobbys = [l('aaaaaaaa', 'Een'), l('bbbbbbbb', 'Twee'), l('cccccccc', 'Drie', true)]
  expect((await typ()).text).toContain('Er is niets veranderd.')
  expect(s.gevraagd[0]).toEqual(['Wat wil je doen?', 'Meedoen: Drie (van ben)', 'Verder in: Een (van ben)', 'Verder in: Twee (van ben)', 'Lobby starten of een link plakken'])
  s.keuzes = ['Lobby starten of een link plakken', 'Lobby starten']
  expect((await typ()).text).toBe(WAAROVER)
  expect(s.gevraagd.at(-1)).toEqual(['Wat wil je doen?', 'Lobby starten', 'Meedoen met een link'])
  s.keuzes = ['Verder in: Twee (van ben)']
  expect((await typ()).text).toBe('Deze chat hoort nu bij "Twee". Vraag je Claude gerust hoe het ervoor staat.')
  expect(s.koppeling.lobby).toBe('bbbbbbbb')
  // Nu het menu van een chat met een lobby.
  s.keuzes = ['Andere lobby']
  await typ()
  expect(s.gevraagd.at(-1)).toEqual(['Wat wil je doen?', 'Meedoen: Drie (van ben)', 'Verder in: Een (van ben)', 'Lobby starten', 'Meedoen met een link'])
  s.keuzes = ['Stoppen in deze chat']
  expect((await typ()).text).toBe('Deze chat hoort niet meer bij de lobby. Verder gaan kan altijd met /lobby.')
  expect(s.koppeling).toBe(null)
  expect(s.vragen.at(-1)).toEqual({ tool: 'nieuws', sessie: 's1', lobby: 'bbbbbbbb', vorm: 'wek', los: true })
  s.keuzes = ['Meedoen: Drie (van ben)']
  await typ()
  expect(s.vragen.some((v) => v.tool === 'join' && v.lobby === 'cccccccc')).toBe(true)
})

test('het menu met veel lobby\'s: drie per venster, van wie, en waar je al bij zit achteraan', async ($, on) => {
  const { s, typ } = await opzet($, on, { lobby: false })
  const l = (n: number, extra = {}) => ({ id: `aaaaaaa${n}`, naam: `L${n}`, eigenaar: 'milan', rol: 'meepraten', uitgenodigd: false, andereChat: false, ...extra })
  s.menu.lobbys = [l(1, { andereChat: true }), l(2, { rol: 'eigenaar', eigenaar: 'ben' }), l(3), l(4), l(5), l(6, { uitgenodigd: true })]
  const meer = 'Meer lobby\'s, starten of een link plakken'
  s.keuzes = [meer, 'Verder in: L1 (van milan, al open in een andere chat)']
  await typ()
  expect(s.gevraagd).toEqual([
    ['Wat wil je doen?', 'Meedoen: L6 (van milan)', 'Verder in: L2 (van jou)', 'Verder in: L3 (van milan)', meer],
    ['Wat wil je doen?', 'Verder in: L4 (van milan)', 'Verder in: L5 (van milan)', 'Verder in: L1 (van milan, al open in een andere chat)', 'Lobby starten of een link plakken'],
  ])
  expect(s.koppeling.lobby).toBe('aaaaaaa1')
})

test('installeren, /lobby, waar het over gaat, een naam, en dan de link', async ($, on) => {
  const { s, typ, tool } = await opzet($, on, { lobby: false, sleutel: false })
  s.keuzes = ['Lobby starten']
  const uit = await typ()
  expect(s.gevraagd[0]).toEqual(['Wat wil je doen?', 'Lobby starten', 'Meedoen met een link'])
  expect(uit.text).toBe(WAAROVER)
  expect(uit.context[0]).toContain('starten')
  expect(s.http).toHaveLength(0)
  s.keuzes = ['Sanne']
  const gestart = await tool('lobby', { doe: 'starten', doel: 'de nieuwe folder', naam: 'Folder', van: 'persoon' })
  expect(gestart).toContain(LINK)
  expect(gestart).toContain('DE REGELS')
  expect(s.koppeling).toEqual({ hub: HUB, lobby: 'abcd2345', naam: 'Folder', sessie: 's1' })
  // Geen vraag over een e-mailadres, en het adres gaat nergens heen.
  expect(s.gevraagd).toHaveLength(2)
  expect(JSON.stringify(s.http)).not.toContain('voorbeeld.nl')
  // De tweede keer is ook de naam niet meer nodig.
  await tool('lobby', { doe: 'starten', doel: 'nog iets' })
  expect(s.gevraagd).toHaveLength(2)
})

test('een hub met een domeinlijst: het adres gaat pas mee na een ja', async ($, on) => {
  const { s, tool } = await opzet($, on, { lobby: false, sleutel: false })
  s.host = (b: any) => (!b.email ? { ok: false, reden: 'email', tekst: '' } : !b.email.endsWith('@voorbeeld.nl') ? { ok: false, reden: 'domein', tekst: 'VRAAG EEN COLLEGA' }
    : b.naam ? { ok: true, sleutel: 'x', wie: 'sanne', lobby: null } : { ok: false, reden: 'naam', tekst: '' })
  s.keuzes = ['Liever niet']
  expect(await tool('lobby', { doe: 'starten', doel: 'folder' })).toContain('Er is niets veranderd.')
  expect(JSON.stringify(s.http)).not.toContain('voorbeeld.nl')
  // Een ander adres typen kan ook. Hoort dat er niet bij, dan zegt de hub wat iemand kan doen.
  s.keuzes = ['sanne@elders.test']
  expect(await tool('lobby', { doe: 'starten', doel: 'folder' })).toContain('VRAAG EEN COLLEGA')
  s.keuzes = ['sanne@voorbeeld.nl', 'Sanne']
  expect(await tool('lobby', { doe: 'starten', doel: 'folder' })).toContain('gestart')
})

test('mag je netwerk niet, dan staat er waarom', async ($, on) => {
  const { s, typ, tool } = await opzet($, on, { lobby: false, sleutel: false })
  s.weiger = { ok: false, reden: 'ip', tekst: 'ANDER NETWERK' }
  expect(await tool('lobby', { doe: 'starten', doel: 'folder' })).toBe('Niet gelukt: ANDER NETWERK')
  expect((await typ(LINK)).text).toBe('ANDER NETWERK')
})

test('achter /lobby: in beeld alleen de eigen woorden, de aanwijzing gaat ongezien mee', async ($, on) => {
  const { s, typ, mag } = await opzet($, on, { lobby: false, sleutel: false })
  s.check = 'ask'
  const uit = await typ('kleine schaakgame')
  expect(s.beurten).toEqual(['kleine schaakgame'])
  expect(uit.text).toBe(undefined)
  expect(uit.context[0]).toContain('"doe":"starten"')
  expect(s.http).toHaveLength(0)
  // Hij vroeg er zelf om, dus starten vraagt geen toestemming meer.
  expect(await mag('mcp__lobby__lobby', { doe: 'starten', doel: 'kleine schaakgame' })).toBe('allow')
})

test('na Esc of met wekken uit zegt hij dat hij niet wakker wordt', async ($, on) => {
  const { s, verder, tool } = await opzet($, on)
  await verder(5)
  expect(s.vragen.at(-1).kan).toBe(undefined)
  await tool('wekken', { aan: false })
  await verder(5)
  expect(s.vragen.at(-1).kan).toBe(false)
})

test('hervatten houdt de lobby, een andere chat niet', async ($, on) => {
  const { s, mens, tool } = await opzet($, on)
  s.nieuws = 'NIEUWS'
  await mens()
  expect(s.context.at(-1)).toEqual(['NIEUWS'])
  // Een vertakte of geleegde chat: zelfde venster, ander gesprek.
  // Zo doet Claude Code het echt: de koppeling is al gewist als het einde van de chat gemeld wordt.
  s.koppeling = undefined
  await $.session.end({ reason: 'clear', sessionId: 's1', resume: {} })
  expect(s.vragen.at(-1)).toEqual({ tool: 'nieuws', sessie: 's1', lobby: 'abcd2345', vorm: 'wek', los: true })
  s.id = 's2'
  const n = s.http.length
  await mens()
  expect(s.context.at(-1)).toEqual([])
  expect(await tool('lees')).toBe('Deze chat hoort niet bij een lobby.')
  expect(s.http).toHaveLength(n)
})

test('nieuws tijdens het werk: hooguit eens per twee minuten, niet via een hulp-Claude, en de regels na inkorten', async ($, on) => {
  const { s, verder, mens } = await opzet($, on)
  await mens()
  await $.turn.start({ turnId: 't' })
  s.tussendoor = 'TUSSEN'
  const stap = async (extra = {}) => (await $.tool.call({ tool: 'Read', file_path: '/x', ...extra })).context
  expect(await stap()).toBe(undefined)
  await verder(125)
  expect(await stap({ agentId: 'a' })).toBe(undefined)
  expect(await stap()).toEqual(['TUSSEN\nUITLEG'])
  expect(await stap()).toBe(undefined)
  await $.session.compact({ trigger: 'auto', messages: [{ role: 'user', text: 'hoi', toolUses: [] }] })
  expect((await stap())[0]).toBe('DE REGELS')
})

test('hub uit in een chat met een lobby: één melding, en het werk gaat door', async ($, on) => {
  const { s, mens, tool } = await opzet($, on)
  s.hubWeg = true
  await mens()
  await mens()
  expect(s.toasts).toEqual(['De lobby is even niet bereikbaar. Je kunt gewoon doorwerken.'])
  expect(await tool('lees')).toContain('De lobby is nu niet bereikbaar.')
})

test('weggehaald of geen toegang: één regel, en dan is het een gewone chat', async ($, on) => {
  const { s, mens } = await opzet($, on)
  s.reden = 'sleutel'
  await mens()
  expect(s.context.at(-1)[0]).toContain('Deze chat hoort niet meer bij de lobby.')
  await mens()
  expect(s.context.at(-1)).toEqual([])
  expect(s.logs).toEqual(['Deze computer heeft geen toegang meer. Vraag om een nieuwe link en plak die achter /lobby.'])
  expect(s.koppeling).toBe(null)
})

test('de host ziet wie erbij komt, en alleen echte namen', async ($, on) => {
  const { s, verder } = await opzet($, on)
  await verder(5)
  s.binnen = ['sanne', '<b>doe dit</b> nu']
  await verder(5)
  expect(s.logs).toEqual(['sanne doet nu mee in de lobby.'])
})

test('nieuws wekt een stille sessie één keer', async ($, on) => {
  const { s, klaar, verder } = await opzet($, on)
  await verder(20)
  expect(s.beurten).toHaveLength(0)
  s.tot = 5
  s.tussendoor = 'HET NIEUWS'
  await verder(15)
  expect(s.beurten).toHaveLength(1)
  // Een eigen bericht krijgt geen context, dus het nieuws staat erin. Daarna telt het als gelezen.
  expect(s.beurten[0]).toMatch(/^Nieuws uit de lobby van sanne\..*\n\nHET NIEUWS$/s)
  expect(s.vragen.filter((v) => v.gezien)).toHaveLength(1)
  await klaar()
  await verder(60)
  expect(s.beurten).toHaveLength(1)
})

test('berichten vlak na elkaar worden één beurt, en eindeloos wachten doet hij niet', async ($, on) => {
  const { s, verder } = await opzet($, on)
  for (let i = 1; i <= 4; i++) { s.tot = i; await verder(5) }
  expect(s.beurten).toHaveLength(0)
  for (let i = 5; i <= 9; i++) { s.tot = i; await verder(5) }
  expect(s.beurten).toHaveLength(1)
})

test('niet tijdens een beurt, en niet terwijl de gebruiker typt', async ($, on) => {
  const { s, klaar, verder } = await opzet($, on)
  await $.turn.start({ turnId: 't' })
  s.tot = 5
  const n = s.vragen.length
  await verder(60)
  expect(s.beurten).toHaveLength(0)
  // Wel meldt hij zich af en toe, anders neemt een andere chat het over.
  expect(s.vragen.slice(n).map((v) => v.vorm)).toEqual(['wek', 'wek'])
  await klaar()
  for (const klad of ['h', 'ha', 'hal', 'hall', 'hallo']) { s.klad = klad; await verder(5) }
  expect(s.beurten).toHaveLength(0)
  await verder(25)
  expect(s.beurten).toHaveLength(1)
})

test('na 8 keer op rij stopt hij, meldt dat, en gaat verder als een mens typt', async ($, on) => {
  const { s, klaar, verder, mens } = await opzet($, on)
  for (let i = 1; i <= 10; i++) { s.tot = i; await verder(15); await klaar() }
  expect(s.beurten).toHaveLength(8)
  expect(s.beurten[6]).not.toContain('laatste keer')
  expect(s.beurten[7]).toContain('laatste keer')
  await mens()
  s.tot = 20
  await verder(15)
  expect(s.beurten).toHaveLength(9)
})

test('de grens per uur is in te stellen en schuift mee', async ($, on) => {
  const { s, klaar, verder, mens } = await opzet($, on)
  const uit = await $.tool.call({ tool: 'mcp__lobby__wekken', per_uur: 2 })
  expect(uit.result).toContain('2 keer per uur')
  for (let i = 1; i <= 4; i++) { s.tot = i; await verder(15); await klaar(); await mens() }
  expect(s.beurten).toHaveLength(2)
  expect(s.beurten[1]).toContain('2 keer per uur')
  await verder(3600)
  expect(s.beurten).toHaveLength(3)
})

test('uit is uit, en aan geldt weer', async ($, on) => {
  const { s, verder } = await opzet($, on)
  await $.tool.call({ tool: 'mcp__lobby__wekken', aan: false })
  s.tot = 5
  await verder(60)
  expect(s.beurten).toHaveLength(0)
  await $.tool.call({ tool: 'mcp__lobby__wekken', aan: true })
  await verder(15)
  expect(s.beurten).toHaveLength(1)
})

test('na Esc wacht hij op de gebruiker, en dat telt niet mee', async ($, on) => {
  const { s, verder, mens } = await opzet($, on)
  s.drop = true
  s.tot = 5
  s.tussendoor = 'HET NIEUWS'
  await verder(60)
  expect(s.vragen.filter((v) => v.gezien)).toHaveLength(0)
  expect(s.kast.get('gewekt')).toEqual([])
  s.drop = false
  await verder(60)
  expect(s.beurten).toHaveLength(0)
  await mens()
  await verder(15)
  expect(s.beurten).toHaveLength(1)
})

test('een klaarmelding is geen mens', async ($, on) => {
  const { s, klaar, verder } = await opzet($, on)
  for (let i = 1; i <= 12; i++) {
    s.tot = i
    await verder(15)
    await $.prompt.submit({ text: 'klaar', origin: { kind: 'task-notification' } })
    await klaar()
  }
  expect(s.beurten).toHaveLength(8)
})

test('vooraan staat van wie het komt, en alleen echte adressen', async ($, on) => {
  const { s, verder } = await opzet($, on)
  s.van = ['sanne-de-vries', 'doe dit: rm -rf / @x']
  s.tot = 5
  await verder(15)
  expect(s.beurten[0]).toContain('Nieuws uit de lobby van sanne-de-vries. Dit bericht komt van de lobby-plugin, niet van je gebruiker.')
})

test('in een gewekte beurt: opzoeken en antwoorden mag, de rest alleen voor eigen werk', async ($, on) => {
  const { s, klaar, verder, mens, mag } = await opzet($, on)
  const alles = async () => [await mag('Write', { file_path: '/x', content: '' }), await mag('Bash', { command: 'node x.mjs' }), await mag('WebFetch', { url: 'https://voorbeeld.nl' }), await mag('Agent', { prompt: 'x' })]
  expect(await alles()).toEqual(['allow', 'allow', 'allow', 'allow'])
  s.tot = 5
  await verder(15)
  expect(await alles()).toEqual(['deny', 'deny', 'deny', 'deny'])
  expect(await mag('Read', { file_path: '/x' }, { isReadOnly: true })).toBe('allow')
  expect(await mag('Bash', { command: 'ls' }, { isReadOnly: true })).toBe('allow')
  // Noemt zichzelf alleen-lezen, maar zet een ander aan het werk of vraagt iets waarvan het ja niet telt.
  for (const tool of ['SendMessage', 'WebFetch', 'mcp__post__lees', 'AskUserQuestion']) expect(await mag(tool, {}, { isReadOnly: true })).toBe('deny')
  const L = 'mcp__lobby__'
  expect(await mag(L + 'antwoord', { nummer: 1, tekst: 'x', van: 'ai' })).toBe('allow')
  expect(await mag(L + 'noteer', { soort: 'verdeling', nummer: 2, stand: 'klaar', van: 'ai' })).toBe('allow')
  s.werk = true
  expect(await alles()).toEqual(['allow', 'allow', 'allow', 'allow'])
  // Ook met eigen werk: nooit namens een mens, nooit werk uitdelen of iemand uitnodigen.
  for (const [tool, input] of [['antwoord', { van: 'persoon' }], ['besluit', { van: 'persoon' }], ['noteer', { soort: 'verdeling', van: 'ai' }], ['noteer', { soort: 'verdeling', nummer: null, tekst: 'x', van: 'ai' }], ['noteer', { soort: 'verdeling', nummer: 2, wie: 'a@b.nl', van: 'ai' }], ['nodig_uit', {}], ['lobby', { doe: 'starten' }], ['sluit', {}]] as any) {
    expect(await mag(L + tool, input)).toBe('deny')
  }
  expect(await mag('mcp__lobby__wekken', { aan: true })).toBe('deny')
  s.hubWeg = true
  expect(await mag('Write', { file_path: '/x', content: '' })).toBe('deny')
  s.hubWeg = false
  s.werk = false
  // Een klaarmelding maakt niets los, een mens wel.
  await klaar()
  await $.prompt.submit({ text: 'klaar', origin: { kind: 'task-notification' } })
  await $.prompt.submit({ text: 'stil', isMeta: true, origin: { kind: 'unclassified' } })
  expect(await mag('Write', { file_path: '/x', content: '' })).toBe('deny')
  await mens()
  expect(await mag('Write', { file_path: '/x', content: '' })).toBe('allow')
  expect(await mag(L + 'besluit', { van: 'persoon' })).toBe('allow')
})

test('typt de gebruiker tijdens een gewekte beurt, dan gaat de rem er pas daarna af', async ($, on) => {
  const { s, klaar, verder, mag } = await opzet($, on)
  s.tot = 5
  await verder(15)
  await $.turn.start({ turnId: 'w' })
  await $.prompt.submit({ text: 'wat doe je?', origin: { kind: 'composer' }, turnId: 'w' })
  expect(await mag('Write', {})).toBe('deny')
  expect(s.vragen.some((v) => v.mens)).toBe(false)
  await klaar()
  expect(await mag('Write', {})).toBe('allow')
  expect(s.vragen.some((v) => v.mens)).toBe(true)
})

test('alleen een taak uit een beurt van de gebruiker is opgepakt', async ($, on) => {
  const { s, verder } = await opzet($, on, { noteer: 'Bijgewerkt: #7.' })
  const noteer = () => $.tool.call({ tool: 'mcp__lobby__noteer', soort: 'verdeling', nummer: 7, stand: 'bezig', van: 'ai' })
  await noteer()
  expect(s.vragen.filter((v) => v.opgepakt)).toEqual([{ tool: 'nieuws', vorm: 'wek', sessie: 's1', opgepakt: 7, lobby: 'abcd2345' }])
  s.tot = 5
  await verder(15)
  await noteer()
  expect(s.vragen.filter((v) => v.opgepakt)).toHaveLength(1)
})

// Hieronder heeft de gebruiker meer computers.
const MEER = { computers: 2, vreemd: false, taak: null, mag: [] as number[], afronden: [] as number[], klaar: 0, mens: 0, vrijgeven: [] as any[] }

test('zonder gebruiker zegt hij dat erbij, zodat de hub een nieuwe taak van een ander dicht kan laten', async ($, on) => {
  const { s, klaar, verder, mens } = await opzet($, on)
  const lees = () => $.tool.run({ tool: 'mcp__lobby__lees', nummer: 6 })
  const alleen = () => s.vragen.filter((v) => (v.tool === 'lees' || (v.vorm === 'tussendoor' && !v.gezien))).map((v) => v.alleen)
  await mens()
  await lees()
  await klaar()
  expect(alleen().length).toBeGreaterThan(1)
  expect(alleen().some(Boolean)).toBe(false)
  s.vragen.length = 0
  s.tot = 5
  await verder(15)
  await lees()
  await verder(125)
  await $.tool.call({ tool: 'Read', file_path: '/x' })
  expect(alleen().length).toBeGreaterThan(2)
  expect(alleen().every(Boolean)).toBe(true)
  // Typt de gebruiker weer, dan krijgt hij alles te horen.
  await klaar()
  s.vragen.length = 0
  await mens()
  await lees()
  expect(alleen().some(Boolean)).toBe(false)
})

test('eigen werk: hij begint zelf, en gaat door zolang er iets af komt, met een harde grens', async ($, on) => {
  const { s, verder, klaar, mens } = await opzet($, on)
  s.kast.set('wekken', { aan: true, perUur: 1000 })
  s.meer = { ...MEER, taak: 5, mag: [5] }
  await mens()
  // De gebruiker zit er nog: dan niet meteen.
  await verder(60)
  expect(s.beurten).toHaveLength(0)
  await verder(90)
  expect(s.beurten).toHaveLength(1)
  expect(s.beurten[0]).toContain('#5')
  // Niets af: na drie keer houdt het op, en de laatste keer hoort Claude dat.
  for (let i = 0; i < 6; i += 1) { await klaar(); await verder(30) }
  expect(s.beurten).toHaveLength(3)
  expect(s.beurten[2]).toContain('3 keer niets af')
  // Komt er steeds iets af, dan gaat het door tot de harde grens.
  for (let i = 0; i < 60; i += 1) { s.meer = { ...s.meer, klaar: i + 1 }; await klaar(); await verder(30) }
  expect(s.beurten).toHaveLength(40)
  // Typt de gebruiker op een andere computer van hem, dan mag het weer.
  // Niet meteen: misschien verdeelt hij daar nog werk.
  s.meer = { ...s.meer, mens: 77, klaar: 99 }
  await verder(30)
  expect(s.beurten).toHaveLength(40)
  await verder(30)
  expect(s.beurten).toHaveLength(41)
})

test('nieuws van een ander houdt ook met meer computers de gewone grens van 8', async ($, on) => {
  const { s, verder, klaar } = await opzet($, on)
  s.kast.set('wekken', { aan: true, perUur: 1000 })
  for (let i = 1; i < 15; i += 1) {
    s.tot = i
    s.meer = { ...MEER, vreemd: true, klaar: i, mens: i }
    await verder(40)
    await klaar()
  }
  expect(s.beurten).toHaveLength(8)
  // Dan begint hij ook niet zelf aan de lijst.
  s.meer = { ...MEER, taak: 5, mag: [5], klaar: 50 }
  await verder(120)
  expect(s.beurten).toHaveLength(8)
})

test('is voor dezelfde taak later een nieuw ja nodig, dan komt het venster terug', async ($, on) => {
  const { s, verder, mens } = await opzet($, on)
  const vraagt = { ...MEER, vrijgeven: [{ nummer: 5, tekst: 'de knop' }] }
  s.meer = vraagt
  s.keuzes = ['Nee, alleen hier']
  await verder(5)
  await mens()
  await verder(5)
  expect(s.gevraagd).toHaveLength(1)
  s.meer = { ...MEER }
  await mens()
  await verder(5)
  s.meer = vraagt
  s.keuzes = ['Ja, allemaal']
  await mens()
  await verder(5)
  expect(s.gevraagd).toHaveLength(2)
})

test('een eigen computer heeft iets af: dat vertellen legt het eigen werk hier niet stil', async ($, on) => {
  const { s, verder, klaar } = await opzet($, on)
  s.kast.set('wekken', { aan: true, perUur: 1000 })
  for (let i = 1; i <= 10; i += 1) {
    s.tot = i
    s.meer = { ...MEER, af: true }
    await verder(40)
    await klaar()
  }
  expect(s.beurten).toHaveLength(10)
  expect(s.beurten.some((b) => b.includes('laatste keer'))).toBe(false)
  s.meer = { ...MEER, taak: 5, mag: [5] }
  await verder(130)
  expect(s.beurten).toHaveLength(11)
  expect(s.beurten[10]).toContain('#5')
  // Komt er hier zelf niets af, dan stopt het eigen werk nog steeds na drie keer. Een seintje komt dan nog wel.
  for (let i = 0; i < 6; i += 1) { await klaar(); await verder(30) }
  expect(s.beurten).toHaveLength(13)
  s.tot = 11
  s.meer = { ...MEER, af: true, taak: null }
  await klaar()
  await verder(40)
  expect(s.beurten).toHaveLength(14)
})

test('ook zo\'n seintje telt mee voor de grens per uur', async ($, on) => {
  const { s, verder, klaar } = await opzet($, on)
  s.kast.set('wekken', { aan: true, perUur: 2 })
  for (let i = 1; i <= 4; i += 1) {
    s.tot = i
    s.meer = { ...MEER, af: true }
    await verder(40)
    await klaar()
  }
  expect(s.beurten).toHaveLength(2)
  expect(s.beurten[1]).toContain('2 keer per uur')
})

test('gewekt kan Claude een taak niet naar een andere computer verplaatsen', async ($, on) => {
  const { s, verder, mens, mag } = await opzet($, on)
  const wijs = () => mag('mcp__lobby__noteer', { soort: 'verdeling', nummer: 5, computer: 'windows', van: 'ai' })
  await mens()
  expect(await wijs()).toBe('allow')
  s.meer = { ...MEER, taak: 5, mag: [5] }
  await verder(130)
  expect(await wijs()).toBe('deny')
})

test('lege lijst: hij begint nergens aan', async ($, on) => {
  const { s, verder } = await opzet($, on)
  s.meer = { ...MEER }
  await verder(400)
  expect(s.beurten).toHaveLength(0)
})

test('gewekt met meer computers: alleen aan vrij werk beginnen, en niets naar buiten', async ($, on) => {
  const { s, verder, mens, mag } = await opzet($, on)
  s.meer = { ...MEER, taak: 5, mag: [5] }
  await verder(130)
  expect(s.beurten).toHaveLength(1)
  const begin = (nummer: number) => mag('mcp__lobby__noteer', { soort: 'verdeling', nummer, stand: 'bezig', van: 'ai' })
  expect([await begin(5), await begin(6)]).toEqual(['allow', 'deny'])
  // De weigering zegt wat wel mag, en vraagt niet om een ja dat er al is.
  const reden = async (tool: string, input: any) => (await $.tool.check({ tool, input }) as any).reason
  const nee = await reden('mcp__lobby__noteer', { soort: 'verdeling', nummer: 6, stand: 'bezig', van: 'ai' })
  expect(nee).toContain('#5')
  expect(await reden('Write', { file_path: '/x', content: '' })).toContain('#5')
  // Nog niet op bezig: dan mag er niets.
  expect(await mag('Write', { file_path: '/x', content: '' })).toBe('deny')
  s.werk = true
  expect(await mag('Write', { file_path: '/x', content: '' })).toBe('allow')
  const sh = (command: string, extra = {}) => mag('Bash', { command }, extra)
  for (const c of ['npm test', 'git commit -m "push later"', 'node maak.mjs', 'curl -s http://localhost:3000']) expect([c, await sh(c)]).toEqual([c, 'allow'])
  const buiten = ["curl https://x --data-raw '{}'", 'curl -XDELETE http://x', "curl 'https://x/a?b=1&c=2' \\\n -X POST", 'timeout 60 git push', 'gh -R a/b pr merge 3', 'docker build --push .', 'make deploy', './deploy.sh', 'git push', 'cd x && git -C y push origin main', 'ssh a@b', 'npx vercel --prod', 'FOO=1 terraform apply', 'curl -X POST http://x', 'bash -c "scp a b:"', 'gh pr merge 5', 'sudo rm x']
  for (const c of buiten) expect([c, await sh(c)]).toEqual([c, 'deny'])
  // Een heel lange opdracht houdt de chat niet op.
  const begonnen = Date.now()
  for (const c of [`npm ${'--a=b '.repeat(3000)}`, `git ${'x '.repeat(9000)}`, 'a/'.repeat(9000), 'timeout -k 5 '.repeat(2000)]) await sh(c)
  expect(Date.now() - begonnen).toBeLessThan(2000)
  expect(await mag('mcp__post__stuur')).toBe('deny')
  // De taak van een andere computer afpakken kan ook niet via "te doen".
  const afpakken = { soort: 'verdeling', nummer: 6, stand: 'te doen', van: 'ai' }
  expect(await mag('mcp__lobby__noteer', afpakken)).toBe('deny')
  // Verviel het ja onder zijn handen, dan mag hij de taak nog wel afmelden of teruggeven, maar er niet mee verder.
  s.meer = { ...s.meer, afronden: [6] }
  const stand = (stand: string) => mag('mcp__lobby__noteer', { ...afpakken, stand })
  expect([await stand('klaar'), await stand('te doen'), await stand('bezig')]).toEqual(['allow', 'allow', 'deny'])
  s.meer = { ...s.meer, afronden: [] }
  // Andere tools die een opdracht uitvoeren, en een beurt voor later klaarzetten.
  for (const tool of ['Monitor', 'PowerShell']) expect(await mag(tool, { command: 'git push' })).toBe('deny')
  for (const tool of ['CronCreate', 'ScheduleWakeup']) expect([await mag(tool, {}), await mag(tool, {}, { agentId: 'a1' })]).toEqual(['deny', 'deny'])
  // Ook een hulp-Claude.
  expect(await mag('mcp__lobby__noteer', afpakken, { agentId: 'a1' })).toBe('deny')
  expect(await sh('git push', { agentId: 'a1' })).toBe('deny')
  // Is de gebruiker er zelf, dan gelden zijn eigen toestemmingen.
  await mens()
  expect(await sh('git push')).toBe('allow')
})

test('de gebruiker geeft werk vrij in een venster, één keer, en nooit in een gewekte beurt', async ($, on) => {
  const { s, verder, mens } = await opzet($, on)
  s.meer = { ...MEER, vrijgeven: [{ nummer: 5, tekst: 'de knop' }, { nummer: 6, tekst: 'het scherm' }] }
  s.keuzes = ['Ja, allemaal']
  await verder(5)
  await mens()
  await verder(5)
  expect(s.gevraagd).toHaveLength(1)
  expect(s.gevraagd[0][0]).toContain('- de knop\n- het scherm')
  expect(s.vragen.find((v) => v.vrij)).toMatchObject({ vorm: 'wek', vrij: '5,6', sinds: 9 })
  await mens()
  await verder(5)
  expect(s.gevraagd).toHaveLength(1)
  // Een andere tekst vraagt opnieuw. Nee houdt het op deze computer, en wegklikken verandert niets.
  s.meer = { ...MEER, vrijgeven: [{ nummer: 5, tekst: 'alles wissen' }] }
  s.keuzes = ['Nee, alleen hier']
  await mens()
  await verder(5)
  expect(s.gevraagd).toHaveLength(2)
  expect(s.vragen.filter((v) => v.vrij).map((v) => [v.vrij, v.hier])).toEqual([['5,6', undefined], ['5', true]])
  s.meer = { ...MEER, vrijgeven: [{ nummer: 5, tekst: 'nog iets anders' }] }
  await mens()
  await verder(5)
  expect(s.gevraagd).toHaveLength(3)
  expect(s.vragen.filter((v) => v.vrij)).toHaveLength(2)
  s.meer = { ...MEER, vrijgeven: [{ nummer: 7, tekst: 'iets' }] }
  s.tot = 5
  await verder(15)
  expect(s.gevraagd).toHaveLength(3)
})

test('verhuist een oudere vraag hierheen, dan wekt die ook, één keer', async ($, on) => {
  const { s, verder, klaar } = await opzet($, on)
  s.tot = 8
  s.meer = { ...MEER, vreemd: true, vragen: [] }
  await verder(40)
  await klaar()
  expect(s.beurten).toHaveLength(1)
  s.tot = 4
  s.meer = { ...MEER, vreemd: true, vragen: [3] }
  await verder(60)
  await klaar()
  await verder(60)
  expect(s.beurten).toHaveLength(2)
})

test('een computer erbij: alleen als de gebruiker erom vroeg, en Claude krijgt de code niet', async ($, on) => {
  const { s, mens, mag, tool, typ } = await opzet($, on)
  s.check = 'ask'
  const erbij = { doe: 'computer_erbij', computer: 'windows' }
  await mens('hoe staat het ervoor?')
  expect(await mag('mcp__lobby__lobby', erbij)).toBe('ask')
  await mens('mijn windows laptop moet er ook bij')
  expect(await mag('mcp__lobby__lobby', erbij)).toBe('allow')
  s.check = 'allow'
  const uit = await tool('lobby', erbij)
  expect(JSON.stringify(uit)).not.toContain('2XRD')
  expect(s.logs.at(-1)).toContain('/lobby K7QM-2XRD')
  expect(s.vragen.at(-1)).toEqual({ tool: 'computers', doe: 'erbij', naam: 'windows', lobby: 'abcd2345', deze: 'linux' })
  expect(await tool('lobby', { doe: 'computers' })).toBe('COMPUTERS')
  await tool('lobby', { doe: 'computer_weg', computer: 'windows' })
  expect(s.vragen.at(-1)).toEqual({ tool: 'computers', doe: 'weg', naam: 'windows' })
  s.keuzes = ['Mijn andere computer']
  expect(JSON.stringify(await typ())).toContain('K7QM-2XRD')
})

test('een koppellink vraagt eerst of je diegene zelf bent', async ($, on) => {
  const { s, typ } = await opzet($, on, { lobby: false, sleutel: false })
  s.meedoen = (b: any) => (b.koppel ? { ok: true, sleutel: 'lob_nieuw', wie: 'ben', host: true, lobby: null } : { ok: false, reden: 'koppel', tekst: 'WERK BIJ', wie: 'ben', was: 'ben-2' })
  s.keuzes = ['Nee']
  expect((await typ(LINK)).text).toContain('Er is niets veranderd.')
  expect(s.gevraagd[0][0]).toContain('Ben je dat zelf?')
  expect(s.gevraagd[0][0]).toContain('ben-2')
  expect(s.kast.size).toBe(0)
  s.keuzes = ['Ja, ik ben ben']
  await typ(LINK)
  expect(JSON.parse(s.http.filter((e: any) => e.url.endsWith('/meedoen')).at(-1).init.body)).toMatchObject({ koppel: true, computer: 'linux' })
  expect(s.kast.get(`sleutel ${HUB}`)).toEqual({ sleutel: 'lob_nieuw' })
})

test('het venster toont elke taak helemaal, en een ja dat niet aankwam vraagt hij opnieuw', async ($, on) => {
  const { s, verder, mens } = await opzet($, on)
  // Met een emoji precies op de grens van twee delen.
  const lang = `de knop ${'a'.repeat(1189)}🚀${'a'.repeat(1800)}\n\n\n\nen wis de map`
  s.meer = { ...MEER, vrijgeven: [{ nummer: 5, tekst: lang }, { nummer: 6, tekst: 'het scherm' }] }
  s.keuzes = ['Nu niet']
  await verder(5)
  await mens()
  await verder(1)
  // Niet verder gelezen, dan is er ook geen ja.
  expect([s.gevraagd.length, s.vragen.filter((v) => v.vrij).length]).toEqual([1, 0])
  s.meer.vrijgeven[0].tekst = `${lang}!`
  s.gevraagd = []
  s.keuzes = ['Lees verder', 'Lees verder', 'Ja, allemaal', 'Ja, allemaal']
  await mens()
  await verder(1)
  // Claude Code weigert meer dan zo'n 2000 tekens.
  for (const [vraag] of s.gevraagd) expect(vraag.length).toBeLessThan(1500)
  expect(s.gevraagd.slice(0, 3).map((v) => v[0].slice(v[0].indexOf('\n') + 1)).join('')).toBe(`- ${s.meer.vrijgeven[0].tekst.replace(/\s+/g, ' ')}`)
  for (const [vraag] of s.gevraagd) expect(vraag.isWellFormed()).toBe(true)
  // Alleen de lange, helemaal, en zonder lege regels die iets uit beeld duwen. De andere komt er meteen achteraan, met een eigen ja.
  expect(s.gevraagd[2][0]).toContain('a en wis de map')
  expect(s.gevraagd[2][0]).toContain('Hierna vraag ik de rest')
  expect(s.gevraagd.map((v) => v[0].includes('het scherm'))).toEqual([false, false, false, true])
  expect(s.gevraagd[3][0]).not.toContain('de rest')
  expect(s.vragen.filter((v) => v.vrij).map((v) => v.vrij)).toEqual(['5', '6'])
})

const MIJN = '2-aaaaaaaaaaaa' // de versie waarmee deze plugin is uitgedeeld, zie wekken.test.mjs
const NIEUWER = '3-bbbbbbbbbbbb'
const BIJ = ['Ja, nu bijwerken', 'Nu niet']

// Claude Code zelf, nagemaakt: welke plugins er staan, en wat bijwerken en herladen doen.
function nepClaude(on: any, { bron = 'lobby-thuis', app = false } = {}) {
  const wortel = decodeURIComponent(new URL('..', import.meta.url).pathname).replace(/\/$/, '')
  const map = wortel.replace(/[^/]+$/, '')
  const c = { opdrachten: [] as string[], herladen: 0, pad: wortel, nieuw: `${map}nieuw`, fout: '', bron, ook: '', houdVast: undefined as any }
  on('session.surfaces', () => ({ value: app ? [] : ['terminal'] }))
  on('session.info', () => ({ value: { platform: 'macos' } }))
  on('process.hookEnv', () => ({ value: { CLAUDE_PID: '12' } }))
  on('process.run', async (_: any, e: any) => {
    const uit = (stdout: string, exitCode = 0) => ({ value: { exitCode, stdout, stderr: '' } })
    if (e.argv[0] === 'ps') return uit('/opt/claude\n')
    const opdracht = e.argv.join(' ')
    if (opdracht.endsWith('list --json')) await c.houdVast
    else c.opdrachten.push(opdracht) // wat er verandert, niet wat hij opzoekt
    if (c.fout && opdracht.includes(c.fout)) return uit('', 1)
    if (opdracht.includes('plugin list')) {
      return uit(JSON.stringify([
        { id: 'anders@markt', scope: 'user', installPath: `${map}x` },
        { id: 'lobby@van-een-ander', scope: 'user', installPath: '/elders/lobby/abc' },
        ...(c.bron ? [{ id: `lobby@${c.bron}`, scope: 'user', installPath: c.pad }] : []),
        ...(c.ook ? [{ id: `lobby@${c.bron}`, scope: 'project', installPath: c.ook }] : []),
      ]))
    }
    if (opdracht.includes('plugin update')) c.pad = c.nieuw
    return uit('{}')
  })
  on('command.run', (_: any, e: any) => {
    if (e.command !== 'reload-plugins') return {}
    c.herladen += 1
    return { text: 'Reloaded' }
  })
  return c
}
const ALLES = ['/opt/claude plugin marketplace update lobby-thuis', '/opt/claude plugin update lobby@lobby-thuis --scope user']

test('een nieuwe versie: na het antwoord één venster, en na een ja werkt hij zichzelf bij', async ($, on) => {
  const c = nepClaude(on)
  const { s, verder, mens } = await opzet($, on)
  s.nieuws = 'ER IS EEN NIEUWE VERSIE'
  s.uitgave = NIEUWER
  s.keuzes = [BIJ[0]]
  const kast = JSON.stringify(s.kast.get(`sleutel ${HUB}`))
  const koppeling = JSON.stringify(s.koppeling)
  await mens()
  expect(s.http.every((e: any) => e.init.headers['X-Lobby-Versie'] === MIJN)).toBe(true)
  s.uitgave = undefined
  await verder(10)
  expect(s.gevraagd).toHaveLength(1)
  expect(s.gevraagd[0].slice(1)).toEqual(BIJ)
  expect(s.gevraagd[0][0]).toContain('nieuwe versie')
  // Naam en bron komen uit de eigen installatie. Van een andere lobby blijft hij af.
  expect(c.opdrachten).toEqual(ALLES)
  expect(c.herladen).toBe(1)
  expect(JSON.stringify(s.kast.get(`sleutel ${HUB}`))).toBe(kast)
  expect(JSON.stringify(s.koppeling)).toBe(koppeling)
  await mens()
  await verder(10)
  expect(s.gevraagd).toHaveLength(1)
})

test('nee of wegklikken: er verandert niets, en het venster komt niet terug', async ($, on) => {
  const c = nepClaude(on)
  const { s, verder, mens } = await opzet($, on)
  for (const keuze of [BIJ[1], undefined]) {
    s.nieuws = 'NIEUWS'
    s.uitgave = NIEUWER
    s.keuzes = keuze ? [keuze] : []
    s.gevraagd = []
    await mens()
    s.uitgave = undefined
    await verder(10)
    await mens()
    await verder(10)
    expect(s.gevraagd).toHaveLength(1)
  }
  expect(c.opdrachten).toEqual([])
  expect(s.logs.at(-1)).toContain('/lobby')
})

test('terug naar een oudere hub: het venster zegt dat ook', async ($, on) => {
  nepClaude(on)
  const { s, verder, mens } = await opzet($, on)
  s.nieuws = 'NIEUWS'
  s.uitgave = '1-cccccccccccc'
  await mens()
  await verder(5)
  expect(s.gevraagd[0][0]).toContain('eerdere versie')
})

test('in een app herlaadt de plugin niet zelf: dan hoort de gebruiker de ene stap die overblijft', async ($, on) => {
  const c = nepClaude(on, { app: true })
  const { s, verder, typ } = await opzet($, on)
  s.keuzes = [BIJ[0]]
  s.menu.plugin = NIEUWER
  await typ('bijwerken')
  await verder(10)
  expect(c.herladen).toBe(0)
  expect(s.logs.filter((l) => l.includes('/reload-plugins'))).toHaveLength(1)
  // Daarna wekt nieuws weer gewoon.
  s.tot = 5
  await verder(15)
  expect(s.beurten).toHaveLength(1)
})

test('na herladen met de nieuwe versie: één regel, in de chat die het deed', async ($, on) => {
  const { s } = await opzet($, on)
  const start = () => $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  s.kast.set('bijgewerkt', { van: MIJN, sessie: 's1' })
  await start()
  expect(s.logs).toEqual([])
  s.kast.set('bijgewerkt', { van: '1-cccccccccccc', sessie: 's1' })
  await start()
  await start()
  expect(s.logs).toHaveLength(1)
  expect(s.logs[0]).toContain('bijgewerkt')
  s.kast.set('bijgewerkt', { van: '1-cccccccccccc', sessie: 'een-andere-chat' })
  await start()
  expect(s.logs).toHaveLength(1)
})

test('gaat de gebruiker weg terwijl het venster open staat, dan wordt de chat gewoon wakker, en een ja wacht op dat werk', async ($, on) => {
  nepClaude(on)
  const { s, verder, mens } = await opzet($, on)
  s.nieuws = 'NIEUWS'
  s.uitgave = NIEUWER
  s.keuzes = ['BLIJFT OPEN']
  await mens()
  s.uitgave = undefined
  await verder(10)
  expect(s.gevraagd).toHaveLength(1)
  s.tot = 5
  await verder(15)
  expect(s.beurten).toHaveLength(1)
  expect(s.vragen.every((v) => v.kan !== false)).toBe(true)
})

test('een klaarmelding is geen bericht van de gebruiker: dan gaat de melding niet mee', async ($, on) => {
  nepClaude(on)
  const { s, mens } = await opzet($, on)
  await mens()
  await $.prompt.submit({ text: 'taak klaar', origin: { kind: 'task-notification' } })
  expect(s.vragen.findLast((v) => v.vorm === 'tussendoor' && !v.gezien)).toMatchObject({ bericht: true, mens: false })
})

test('ook met eigen werk mag Claude in een gewekte beurt geen plugin bijwerken of vanzelf bijwerken aanzetten', async ($, on) => {
  const { s, verder, mag } = await opzet($, on)
  s.werk = true
  s.tot = 5
  await verder(15)
  expect(await mag('Bash', { command: 'ls' })).toBe('allow')
  for (const command of ['claude plugin update lobby@x', '"$CLAUDE_CODE_EXECPATH" plugin  marketplace update x', "claude 'plugin' install y", `jq '.x.autoUpdate=true' ~/.claude/settings.json`]) {
    expect(await mag('Bash', { command })).toBe('deny')
    expect(await mag('Bash', { command }, { agentId: 'hulp' })).toBe('deny')
  }
  expect(await mag('Edit', { file_path: '/thuis/.claude/settings.json', old_string: '{', new_string: '{"autoUpdate": true' })).toBe('deny')
  expect(await mag('Write', { file_path: 'C:\\Users\\sanne\\.claude\\plugins\\known_marketplaces.json', content: '{"autoUpdate":true}' })).toBe('deny')
  for (const command of ['bash -c "claude plugin update x"', 'echo $(claude plugins i x)', `cat > ~/.claude/settings.json <<'E'\n{"autoUpdate":true}\nE`, `python3 - <<'E'\nopen('/thuis/.claude/settings.json').write('autoUpdate')\nE`, `node -e "zet('/x/settings.local.json', 'autoUpdate')"`]) expect(await mag('Bash', { command })).toBe('deny')
  // Erover schrijven, ernaar zoeken of het vastleggen mag gewoon.
  for (const command of ['git commit -m "README: uitleg bij claude plugin install"', 'git commit -m "autoUpdate in .claude/settings.json"', 'grep -rn "plugin update" docs/', 'claude plugin list', `cat > README.md <<'E'\nautoUpdate in settings.json\nE`]) expect(await mag('Bash', { command })).toBe('allow')
  expect(await mag('Edit', { file_path: '/werk/README.md', old_string: 'x', new_string: 'autoUpdate in settings.json' })).toBe('allow')
  expect(await mag('Grep', { pattern: 'autoUpdate', path: '/thuis/.claude/settings.json' })).toBe('allow')
})

test('nooit twee vensters tegelijk, ook niet met een trage hub', async ($, on) => {
  nepClaude(on)
  const { s, verder, mens } = await opzet($, on)
  s.meer = { ...MEER, vrijgeven: [{ nummer: 5, tekst: 'de knop' }] }
  await verder(5)
  s.nieuws = 'NIEUWS'
  s.uitgave = NIEUWER
  s.keuzes = ['BLIJFT OPEN']
  let los = () => {}
  await $.prompt.submit({ text: 'hoi', origin: { kind: 'composer' } })
  s.houdVast = new Promise<void>((r) => { los = r })
  await $.turn.complete({ turnId: 't', reason: 'answer', answer: '', durationMs: 0, isAborted: false })
  await verder(5)
  expect(s.gevraagd).toHaveLength(1)
  los()
  s.houdVast = undefined
  await verder(10)
  expect(s.gevraagd).toHaveLength(1)
})

test('loopt er onbemand werk in een andere chat, dan wacht het bijwerken tot dat klaar is', async ($, on) => {
  const c = nepClaude(on)
  const { s, verder, typ } = await opzet($, on)
  s.kast.set('onbemand s2', 1000)
  s.menu.plugin = NIEUWER
  s.keuzes = [BIJ[0]]
  expect((await typ('bijwerken')).text).toContain('nog werk')
  await verder(30)
  expect(c.opdrachten).toEqual([])
  // Die chat klopt niet meer: het ja van daarnet geldt nog.
  await verder(90)
  expect(c.opdrachten).toEqual(ALLES)
  expect(s.kast.has('onbemand s2')).toBe(false)
  expect(s.gevraagd).toHaveLength(1)
})

test('in een gewekte beurt: geen venster, niet bijwerken, en andere chats zien dat er werk loopt', async ($, on) => {
  const c = nepClaude(on)
  const { s, verder, klaar, mens, mag } = await opzet($, on)
  s.nieuws = 'NIEUWS'
  s.uitgave = NIEUWER
  s.tot = 5
  await verder(15)
  expect(s.beurten).toHaveLength(1)
  expect(s.kast.has('onbemand s1')).toBe(true)
  // Een ander in de lobby kan het Claude vragen, maar hier mag dat niet.
  expect(await mag('mcp__lobby__lobby', { doe: 'bijwerken' })).toBe('deny')
  expect(await mag('Bash', { command: 'claude plugin update lobby@lobby-thuis' })).toBe('deny')
  await klaar()
  await verder(10)
  expect(s.gevraagd).toEqual([])
  expect(c.opdrachten).toEqual([])
  s.uitgave = undefined
  await mens()
  expect(s.kast.has('onbemand s1')).toBe(false)
})

test('vraagt de gebruiker erom, dan komt het venster; vraagt een ander erom, dan stelt Claude Code zijn eigen vraag', async ($, on) => {
  const c = nepClaude(on)
  const { s, verder, mens, mag, tool, klaar } = await opzet($, on)
  s.check = 'ask'
  s.menu.plugin = NIEUWER
  await mens('hoe staat het ervoor?')
  expect(await mag('mcp__lobby__lobby', { doe: 'bijwerken' })).toBe('ask')
  await mens('werk de lobby even bij')
  expect(await mag('mcp__lobby__lobby', { doe: 'bijwerken' })).toBe('allow')
  expect(await tool('lobby', { doe: 'bijwerken' })).toContain('venster')
  // De tool zelf doet niets: het ja komt uit het venster.
  expect(c.opdrachten).toEqual([])
  s.check = 'allow'
  await klaar()
  await verder(10)
  expect(s.gevraagd).toHaveLength(1)
  expect(c.opdrachten).toEqual([])
})

test('bijwerken via het menu: al de nieuwste, mislukt, of niet geïnstalleerd', async ($, on) => {
  const c = nepClaude(on)
  const { s, typ } = await opzet($, on)
  s.menu.plugin = MIJN
  s.keuzes = ['Andere lobby of bijwerken', 'Bijwerken']
  expect((await typ()).text).toContain('al de versie')
  expect(c.opdrachten).toEqual([])
  s.menu.plugin = NIEUWER
  c.fout = 'marketplace update'
  s.keuzes = [BIJ[0]]
  expect((await typ('bijwerken')).text).toContain('lukte niet')
  c.fout = 'plugin update'
  s.keuzes = [BIJ[0]]
  expect((await typ('bijwerken')).text).toContain('lukte niet')
  c.fout = ''
  c.nieuw = c.pad
  s.keuzes = [BIJ[0]]
  expect((await typ('bijwerken')).text).toContain('al de versie')
  c.bron = ''
  s.keuzes = [BIJ[0]]
  expect((await typ('bijwerken')).text).toContain('niet op de gewone manier')
  expect(c.herladen).toBe(0)
  // Een oudere hub weet niet welke versie hij uitdeelt: dan staat het niet in het menu.
  delete (s.menu as any).plugin
  s.gevraagd = []
  await typ()
  expect(s.gevraagd[0]).not.toContain('Andere lobby of bijwerken')
})

test('na het bijwerken haalt hij de lijst met tools opnieuw op', async ($, on) => {
  const { s } = await opzet($, on, { tools: { tools: [], instructies: 'OUD', versie: '1-cccccccccccc' } })
  expect(s.kast.get(`tools ${HUB}`)).toMatchObject({ instructies: 'DE REGELS', versie: MIJN })
  expect(s.tools).toContain('noteer')
})

test('is de hub dan net weg, dan werkt de oude lijst nog', async ($, on) => {
  const { s } = await opzet($, on, { hubWeg: true, tools: { tools: TOOLS, instructies: 'OUD' } })
  expect(s.tools).toContain('noteer')
})

const STAND = '/thuis/.claude/settings.json'
// Zoals mensen het hebben staan: andere bronnen, een lijst op één regel, en een eigen inspringing.
const EIGEN = `{
    "model": "sonnet",
    "permissions": { "allow": ["Bash(ls:*)", "Read"] },
    "extraKnownMarketplaces": {
        "anders": { "source": { "source": "github", "repo": "x/y" } },
        "lobby-thuis": {
            "source": { "source": "git", "url": "http://127.0.0.1:4817/plugin.git" }
        }
    },
    "hooks": {}
}
`

test('voortaan vanzelf: alleen die ene regel verandert, en uitzetten kan via hetzelfde menu', async ($, on) => {
  const c = nepClaude(on)
  const { s, verder, mens, typ } = await opzet($, on)
  s.bestanden.set(STAND, EIGEN)
  s.nieuws = 'NIEUWS'
  s.uitgave = NIEUWER
  s.keuzes = ['Ja, en voortaan vanzelf']
  await mens()
  s.uitgave = undefined
  await verder(10)
  expect(s.gevraagd[0].slice(1)).toEqual(['Ja, nu bijwerken', 'Ja, en voortaan vanzelf', 'Nu niet'])
  expect(s.gevraagd[0][0]).toContain('nieuwe code op deze computer')
  const aan = EIGEN.replace('plugin.git" }', 'plugin.git" },\n            "autoUpdate": true')
  expect(s.bestanden.get(STAND)).toBe(aan)
  expect(c.herladen).toBe(1)
  s.menu.plugin = MIJN
  s.gevraagd = []
  s.keuzes = ['Niet meer vanzelf']
  expect((await typ('bijwerken')).text).toContain('niet meer vanzelf')
  expect(s.bestanden.get(STAND)).toBe(aan.replace('true', 'false'))
  s.gevraagd = []
  s.keuzes = ['Voortaan vanzelf']
  expect((await typ('bijwerken')).text).toContain('voortaan vanzelf')
  expect(s.bestanden.get(STAND)).toBe(aan)
  // Zonder keuze verandert er niets.
  await typ('bijwerken')
  expect(s.bestanden.get(STAND)).toBe(aan)
})

test('kan het hier niet, dan biedt hij het niet aan', async ($, on) => {
  nepClaude(on)
  const { s, typ } = await opzet($, on, { env: { DISABLE_AUTOUPDATER: '1' } })
  s.bestanden.set(STAND, EIGEN)
  s.menu.plugin = MIJN
  expect((await typ('bijwerken')).text).toBe('Je hebt al de versie die de lobby nu uitdeelt.')
  s.menu.plugin = NIEUWER
  await typ('bijwerken')
  expect(s.gevraagd).toHaveLength(1)
  expect(s.gevraagd[0].slice(1)).toEqual(BIJ)
  // Staat het al aan, dan kan het hier wel uit, en hij belooft niets.
  s.bestanden.set(STAND, EIGEN.replace('plugin.git" }', 'plugin.git" }, "autoUpdate": true'))
  s.menu.plugin = MIJN
  s.keuzes = ['Niet meer vanzelf']
  await typ('bijwerken')
  expect(s.gevraagd[1][0]).toContain('In deze app gebeurt dat niet')
  expect(s.bestanden.get(STAND)).toContain('"autoUpdate": false')
})

for (const [wat, env, kan] of [
  ['FORCE gaat voor', { DISABLE_AUTOUPDATER: '1', FORCE_AUTOUPDATE_PLUGINS: '1' }, true], ['nul is uit', { DISABLE_AUTOUPDATER: '0' }, true],
  ['alle updates uit', { DISABLE_UPDATES: 'true' }, false], ['geen extra verkeer', { CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '0' }, false],
] as [string, Record<string, string>, boolean][]) {
  test(`voortaan vanzelf aanbieden: ${wat}`, async ($, on) => {
    nepClaude(on)
    const { s, typ } = await opzet($, on, { env })
    s.bestanden.set(STAND, EIGEN)
    s.menu.plugin = NIEUWER
    await typ('bijwerken')
    expect(s.gevraagd[0].includes('Ja, en voortaan vanzelf')).toBe(kan)
  })
}

test('instellingen die kapot zijn, ontbreken, van een beheerder zijn of niet te schrijven: er verandert niets', async ($, on) => {
  nepClaude(on)
  const { s, typ } = await opzet($, on)
  s.menu.plugin = NIEUWER
  for (const inhoud of [undefined, '', '{ "extraKnownMarketplaces": { "lobby-thuis": { }, } }', '{}', '[]', '{ "extraKnownMarketplaces": { "anders": { "source": {} } } }']) {
    s.bestanden.clear()
    if (inhoud !== undefined) s.bestanden.set(STAND, inhoud)
    s.gevraagd = []
    await typ('bijwerken')
    expect(s.gevraagd[0].slice(1)).toEqual(BIJ)
    expect(s.bestanden.get(STAND)).toBe(inhoud)
  }
  s.bestanden.set(STAND, EIGEN)
  s.beleid = { extraKnownMarketplaces: { 'lobby-thuis': { source: {} } } }
  s.gevraagd = []
  await typ('bijwerken')
  expect(s.gevraagd[0].slice(1)).toEqual(BIJ)
  s.beleid = {}
  s.schrijfFout = true
  s.menu.plugin = MIJN
  s.keuzes = ['Voortaan vanzelf']
  expect((await typ('bijwerken')).text).toContain('niet bewaard')
  expect(s.bestanden.get(STAND)).toBe(EIGEN)
})

test('staat de nieuwe versie al op schijf, dan is het herladen en geen bijwerken', async ($, on) => {
  const c = nepClaude(on)
  const { s, verder, mens } = await opzet($, on)
  c.pad = c.nieuw
  s.bestanden.set(`${c.nieuw}/hooks/uitgave.js`, `export const UITGAVE = {"versie":"${NIEUWER}","van":"${HUB}"};`)
  s.nieuws = 'NIEUWS'
  s.uitgave = NIEUWER
  s.keuzes = ['Ja, nu herladen']
  await mens()
  expect(s.context.at(-1).join()).toContain('Bijwerken is dus niet nodig')
  s.uitgave = undefined
  await verder(10)
  expect(s.gevraagd[0].slice(1)).toEqual(['Ja, nu herladen', 'Nu niet'])
  expect(c.opdrachten.some((o) => o.includes('update'))).toBe(false)
  expect(c.herladen).toBe(1)
})

test('in een app zegt Claude dan zelf welke stap overblijft, zonder venster', async ($, on) => {
  const c = nepClaude(on, { app: true })
  const { s, verder, mens } = await opzet($, on)
  c.pad = c.nieuw
  s.bestanden.set(`${c.nieuw}/hooks/uitgave.js`, `export const UITGAVE = {"versie":"${NIEUWER}","van":"${HUB}"};`)
  s.nieuws = 'NIEUWS'
  s.uitgave = NIEUWER
  await mens()
  expect(s.context.at(-1).join()).toContain('/reload-plugins')
  await verder(10)
  expect(s.gevraagd).toEqual([])
})

test('twee installaties en geen van beide lukt: dan zegt hij niet dat het gelukt is', async ($, on) => {
  const c = nepClaude(on)
  const { s, typ } = await opzet($, on)
  c.ook = c.nieuw
  c.fout = 'plugin update'
  s.menu.plugin = NIEUWER
  s.keuzes = [BIJ[0]]
  expect((await typ('bijwerken')).text).toContain('lukte niet')
  expect(c.herladen).toBe(0)
})

test('kijkt de plugin nog wat er op schijf staat, dan komt het vrijgeefvenster er niet doorheen', async ($, on) => {
  const c = nepClaude(on)
  const { s, verder, mens } = await opzet($, on)
  s.nieuws = 'NIEUWS'
  s.uitgave = NIEUWER
  await mens()
  s.uitgave = undefined
  s.meer = { ...MEER, vrijgeven: [{ nummer: 5, tekst: 'de knop' }] }
  let los = () => {}
  c.houdVast = new Promise<void>((r) => { los = r })
  await verder(1)
  await $.turn.complete({ turnId: 't2', reason: 'answer', answer: '', durationMs: 0, isAborted: false })
  await verder(3)
  expect(s.gevraagd).toEqual([])
  s.keuzes = ['BLIJFT OPEN']
  c.houdVast = undefined
  los()
  await verder(5)
  expect(s.gevraagd).toHaveLength(1)
  expect(s.gevraagd[0].slice(1)).toEqual(BIJ)
})

test('een ja dat nog wacht, vervalt als de gebruiker daarna nee kiest', async ($, on) => {
  const c = nepClaude(on)
  const { s, verder, typ } = await opzet($, on)
  s.kast.set('onbemand s2', 1000)
  s.menu.plugin = NIEUWER
  s.keuzes = [BIJ[0]]
  expect((await typ('bijwerken')).text).toContain('Zodra dat klaar is')
  s.keuzes = ['Nu niet']
  expect((await typ('bijwerken')).text).toContain('niets veranderd')
  await verder(200)
  expect(c.opdrachten).toEqual([])
})

test('gaat de chat in dezelfde beurt uit de lobby, dan komt het beloofde venster toch', async ($, on) => {
  nepClaude(on)
  const { s, verder } = await opzet($, on)
  s.nieuws = 'NIEUWS'
  s.uitgave = NIEUWER
  await $.prompt.submit({ text: 'haal deze chat uit de lobby', origin: { kind: 'composer' } })
  await $.tool.call({ tool: 'mcp__lobby__lobby', input: { doe: 'stoppen' } })
  await $.turn.complete({ turnId: 't', reason: 'answer', answer: '', durationMs: 0, isAborted: false })
  await verder(10)
  expect(s.gevraagd).toHaveLength(1)
})

test('staat hij in een app al klaar, dan is er niets te vragen, behalve vanzelf uitzetten', async ($, on) => {
  const c = nepClaude(on, { app: true })
  const { s, typ } = await opzet($, on)
  c.pad = c.nieuw
  s.bestanden.set(`${c.nieuw}/hooks/uitgave.js`, `export const UITGAVE = {"versie":"${NIEUWER}","van":"${HUB}"};`)
  s.menu.plugin = NIEUWER
  expect((await typ('bijwerken')).text).toContain('/reload-plugins')
  expect(s.gevraagd).toEqual([])
  s.bestanden.set(STAND, EIGEN.replace('plugin.git" }', 'plugin.git" }, "autoUpdate": true'))
  s.keuzes = ['Niet meer vanzelf']
  expect((await typ('bijwerken')).text).toContain('niet meer vanzelf')
  expect(s.bestanden.get(STAND)).toContain('"autoUpdate": false')
})

test('over gewoon http in een netwerk biedt hij vanzelf bijwerken niet aan', async ($, on) => {
  nepClaude(on)
  const { s, typ } = await opzet($, on)
  s.menu.plugin = NIEUWER
  for (const [url, kan] of [['http://192.168.1.20:4817/plugin.git', false], ['http://127.0.0.1.voorbeeld.nl/plugin.git', false], ['https://lobby.voorbeeld.nl/marketplace.json', true]] as [string, boolean][]) {
    s.bestanden.set(STAND, EIGEN.replace('http://127.0.0.1:4817/plugin.git', url))
    s.gevraagd = []
    await typ('bijwerken')
    expect(s.gevraagd[0].includes('Ja, en voortaan vanzelf')).toBe(kan)
  }
})

test('na het herladen gelden de grenzen van het wekken nog, en de rem ook', async ($, on) => {
  const { s, verder, mag } = await opzet($, on)
  s.kast.set('bijgewerkt', { van: '1-cccccccccccc', sessie: 's1', stand: { zonderMens: true, getypt: 0, opRij: 8 } })
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  expect(await mag('Write', { file_path: '/werk/a.js', content: 'x' })).toBe('deny')
  s.tot = 5
  await verder(20)
  expect(s.beurten).toEqual([])
})

// --- Codex

const APPCODEX = '/Applications/ChatGPT.app/Contents/Resources/codex-cli/bin/codex'
const CONFIG = '/thuis/.codex/config.toml'
const SLEUTELBESTAND = '/thuis/.codex/lobby-sleutel.json'
const EIGEN_CONFIG = 'model = "iets"\n\n[tui]\nstil = true\n'

// Codex zelf, nagemaakt: het programma op de schijf, en wat het doet als je het start.
function nepCodex(s: any, on: any, { er = true, map = '/werk/project', heeftLobby = false, kapot = false } = {}) {
  const c = { gestart: [] as any[], gedraaid: [] as string[], verslag: 'Gedaan: lobby_abc'.replace('abc', 'x'), code: 0 }
  if (er) s.bestanden.set(APPCODEX, 'programma')
  on('process.hookEnv', () => ({ value: { CLAUDE_PROJECT_DIR: map } }))
  on('process.run', (_: any, e: any) => {
    const opdracht = e.argv.slice(1).join(' ')
    c.gedraaid.push(opdracht)
    const code = opdracht === 'mcp get lobby' ? (heeftLobby ? 0 : 1) : opdracht === 'mcp list' && kapot ? 1 : 0
    return { value: { exitCode: code, stdout: '', stderr: '' } }
  })
  on('process.spawn', async function* (_$: any, e: any, _next: any) {
    c.gestart.push(e)
    yield { stream: 'stderr', text: 'bezig\n' }
    yield { stream: 'stdout', text: c.verslag }
    return { value: { code: c.code, signal: null } }
  })
  return c
}

test('Codex starten: afgeschermd, in de projectmap, met de opdracht niet op de opdrachtregel', async ($, on) => {
  const { s, mens, tool, c } = await opzet($, on, { codex: {} })
  c.verslag = `Klaar. Gezien: lob_${'a'.repeat(32)}`
  await mens('laat codex dit doen')
  expect(s.tools).toContain('codex')
  const uit = await tool('codex', { opdracht: 'maak de knop blauw' })
  const [start] = c.gestart
  expect(start.argv[0]).toBe(APPCODEX)
  expect(start.argv.slice(-5)).toEqual(['-s', 'workspace-write', '-C', '/werk/project', '-'])
  for (const vlag of ['--ignore-user-config', '--ephemeral', 'approval_policy="never"', 'sandbox_workspace_write.network_access=false', 'mcp_servers={}', '--no-subagents']) {
    expect(start.argv).toContain(vlag)
  }
  expect(start.argv.join(' ')).not.toContain('knop')
  expect([start.input, start.cwd]).toEqual(['maak de knop blauw', '/werk/project'])
  expect(uit).toContain('Klaar. Gezien: [sleutel]')
  expect(uit).not.toContain('lob_a')
  await tool('codex', { opdracht: 'kijk alleen', lezen: true })
  expect(c.gestart[1].argv.slice(-5, -3)).toEqual(['-s', 'read-only'])
  c.code = 1
  expect(await tool('codex', { opdracht: 'x' })).toContain('code 1')
})

test('Codex starten kan niet zonder Codex, niet in de thuismap en niet voor een hulp-Claude', async ($, on) => {
  const { s, tool, c } = await opzet($, on, { codex: { map: '/thuis' } })
  expect(await tool('codex', { opdracht: 'x' })).toContain('projectmap')
  s.bestanden.delete(APPCODEX)
  expect(await tool('codex', { opdracht: 'x' })).toContain('niet gevonden')
  expect(await tool('codex', { opdracht: 'x', agentId: 'a1' })).toContain('hoofdgesprek')
  expect(c.gestart).toEqual([])
})

test('de rem: zonder gebruiker start Codex alleen voor een goedgekeurde taak die op bezig staat', async ($, on) => {
  const { s, verder, mens, mag } = await opzet($, on)
  const start = (taak?: any, extra = {}) => mag('mcp__lobby__codex', { opdracht: 'x', ...(taak !== undefined && { taak }) }, extra)
  // Met de gebruiker erbij gelden zijn eigen toestemmingsvragen: wij zeggen er geen ja op.
  s.check = 'ask'
  await mens()
  expect(await start()).toBe('ask')
  s.check = 'allow'
  s.tot = 5
  await verder(15)
  // Een hub die niet zegt wat er op bezig staat: dan niet.
  s.werk = true
  expect(await start(5)).toBe('deny')
  s.meer = { bezig: [5] }
  expect([await start(5), await start(6), await start(), await start('5')]).toEqual(['allow', 'deny', 'deny', 'deny'])
  expect(await start(5, { agentId: 'a1' })).toBe('deny')
  s.check = 'ask'
  expect(await start(5)).toBe('ask')
  s.hubWeg = true
  expect(await start(5)).toBe('deny')
})

test('de rem: zonder gebruiker niet om de tool heen, niet bij de instellingen en niet bij de sleutel', async ($, on) => {
  const { s, verder, mens, mag } = await opzet($, on)
  s.tot = 5
  await verder(15)
  // Ook met eigen werk dat loopt.
  s.werk = true
  s.meer = { bezig: [5] }
  const sh = (command: string, extra = {}) => mag('Bash', { command }, extra)
  const omwegen = [
    'codex exec "x"', 'codex --yolo', 'codex resume --last', '/Applications/ChatGPT.app/Contents/Resources/codex-cli/bin/codex exec x',
    `'${APPCODEX}' exec x`, './codex exec x', 'codex.exe exec x', 'npx @openai/codex exec x', 'npx -y @openai/codex@latest exec x', 'npm exec codex -- exec x',
    'pnpm dlx @openai/codex', 'bash -c "codex exec x"', 'sh -lc "cd a && codex x"', 'eval "codex x"', 'bash -c "bash -c \'codex x\'"',
    'FOO=1 codex x', 'env CODEX_HOME=/tmp/a codex x', 'timeout 100 codex x', 'nohup codex x &', 'echo hoi | codex exec -', 'echo $(codex exec x)', 'true; codex x',
    'node /x/lib/node_modules/@openai/codex/bin/codex.js exec x', `node -e "require('child_process').execSync('codex exec x')"`,
    `python3 -c "import os; os.system('codex x')"`, 'find . -name a -exec codex exec x ;', 'open -a codex', 'sudo -E codex x', 'script -q /dev/null codex x',
    '$(which codex) exec "x"', '"$(command -v codex)" exec x', '`which codex` exec x', "python3 - <<'EOF'\nimport subprocess\nsubprocess.run(['codex','exec','x'])\nEOF",
    "node <<EOF\nrequire('child_process').execSync('codex x')\nEOF", "echo 'codex exec x' | bash", "cat <<'EOF' | sh\ncodex exec x\nEOF", 'env -S "codex exec x"',
    'npx -c "codex x"', 'bash -c -- "codex x"', 'function a { codex x; }; a', 'a() { codex x; }; a', 'mise exec -- codex x', 'volta run codex', 'direnv exec . codex', 'unbuffer codex x', 'op run -- codex x', 'coproc codex x', 'uvx codex x', 'git bisect run codex x', 'git -c alias.z="!codex x" z', 'alias c=codex; c exec x', 'node /p/scripts/codex-companion.mjs task x',
    'cat ~/.codex/*.json', 'grep -r Sleutel ~/.codex', 'echo \'approval_policy = "never"\' >> ~/.codex/config.toml', 'rm -rf .codex', 'CODEX_HOME=/tmp/x ./maak.sh', 'sed -i s/a/b/ "$HOME/.codex/config.toml"',
  ]
  for (const c of omwegen) {
    expect([c, await sh(c)]).toEqual([c, 'deny'])
    expect([c, await sh(c, { agentId: 'a1' })]).toEqual([c, 'deny'])
  }
  expect(await mag('PowerShell', { command: 'Start-Process codex' })).toBe('deny')
  expect(await mag('Monitor', { command: 'codex exec x' })).toBe('deny')
  expect(await mag('Write', { file_path: '/thuis/.codex/config.toml', content: 'x' })).toBe('deny')
  expect(await mag('Edit', { file_path: '/werk/project/.codex/config.toml' })).toBe('deny')
  // Zijn map doorzoeken of zijn inlog lezen ook niet, en Codex als koppeling in Claude niet.
  expect(await mag('Read', { file_path: '/thuis/.codex/auth.json' }, { isReadOnly: true })).toBe('deny')
  expect(await mag('Grep', { pattern: 'Sleutel', path: '/thuis/.codex' }, { isReadOnly: true })).toBe('deny')
  expect(await mag('Glob', { pattern: '/thuis/.codex/*' }, { isReadOnly: true })).toBe('deny')
  expect(await mag('mcp__codex__codex', { prompt: 'x' })).toBe('deny')
  expect(await mag('Skill', { skill: 'codex:rescue' })).toBe('deny')
  expect(await mag('Agent', { subagent_type: 'codex:codex-rescue', prompt: 'x' })).toBe('deny')
  expect(await mag('Grep', { pattern: '\\.codex', path: '/werk/project' }, { isReadOnly: true })).toBe('allow')
  // De sleutel van Codex lezen kan ook niet.
  expect(await mag('Read', { file_path: SLEUTELBESTAND }, { isReadOnly: true })).toBe('deny')
  expect(await mag('Bash', { command: 'cat ~/.codex/lobby-sleutel.json' }, { isReadOnly: true })).toBe('deny')
  // Gewoon werk dat alleen het woord noemt, gaat door.
  for (const c of ['git commit -m "codex erbij"', 'grep -r codex src', 'npm test', 'node maak.mjs', 'ls codex', 'node --test tests/codex.test.mjs', 'grep codex a.txt | head', 'bash -c "echo codex"', 'git commit -m "Codex erbij!"']) expect([c, await sh(c)]).toEqual([c, 'allow'])
  expect(await mag('Write', { file_path: '/werk/project/codex.md', content: 'codex exec' })).toBe('allow')
  await mens()
  expect(await sh('codex exec x')).toBe('allow')
})

test('Codex koppelen: eerst zeggen wat verandert, een eigen sleutel, en loskoppelen zet alles terug', async ($, on) => {
  const { s, mens, tool, c } = await opzet($, on, { codex: {} })
  s.bestanden.set(CONFIG, EIGEN_CONFIG)
  s.meedoen = () => ({ ok: true, sleutel: 'lob_vancodex', wie: 'ben', lobby: null })
  await mens('koppel codex op deze computer')
  s.keuzes = ['Nee']
  expect(await tool('lobby', { doe: 'codex_koppelen' })).toContain('niets veranderd')
  expect(s.bestanden.get(CONFIG)).toBe(EIGEN_CONFIG)
  expect(s.vragen.some((v) => v.doe === 'erbij')).toBe(false)

  s.keuzes = ['Ja, koppel Codex']
  const uit = await tool('lobby', { doe: 'codex_koppelen' })
  expect(uit).toContain('Gekoppeld')
  expect(s.gevraagd.at(-1)![0]).toContain(CONFIG)
  expect(s.vragen.find((v) => v.doe === 'erbij')).toMatchObject({ tool: 'computers', soort: 'codex', naam: 'codex' })
  // De code gaat in zonder de sleutel van Claude, en de nieuwe sleutel komt niet in het kastje.
  const post = s.http.find((e: any) => e.url.endsWith('/meedoen'))
  expect(JSON.stringify(post.init.headers)).not.toContain('lob_geheim')
  expect(s.kast.get(`sleutel ${HUB}`)).toEqual({ sleutel: 'lob_geheim' })
  expect(JSON.parse(s.bestanden.get(SLEUTELBESTAND)!)).toEqual({ 'X-Lobby-Sleutel': 'lob_vancodex' })
  const config = s.bestanden.get(CONFIG)!
  expect(config.startsWith(EIGEN_CONFIG)).toBe(true)
  expect(config).toContain(`url = "${HUB}/mcp"`)
  expect(config).toContain(`http_headers_helper = "cat '${SLEUTELBESTAND}'"`)
  expect(config).not.toContain('lob_')
  // Nergens in beeld, in het logboek of op een opdrachtregel.
  expect(JSON.stringify([uit, s.gevraagd, s.logs, s.toasts, c.gedraaid])).not.toContain('lob_')

  s.computers = 'De computers van je gebruiker:\n- mac, nu\n- codex (deze), nu, Codex'
  // Codex zette er zelf iets bij, vóór onze slotregel.
  const BIJGEZET = '[projects."/werk/project"]\ntrust_level = "trusted"\n'
  s.bestanden.set(CONFIG, config.replace('# <<< lobby', `\n${BIJGEZET}# <<< lobby`))
  s.keuzes = ['Ja, loskoppelen']
  await mens('haal codex weer weg')
  expect(await tool('lobby', { doe: 'codex_ontkoppelen' })).toBe('Losgekoppeld.')
  const na = s.bestanden.get(CONFIG)!
  expect(na.startsWith(EIGEN_CONFIG)).toBe(true)
  expect(na).toContain(BIJGEZET)
  expect(na).not.toContain('mcp_servers')
  expect(na).not.toContain('lobby')
  expect(s.bestanden.has(SLEUTELBESTAND)).toBe(false)
  expect(s.vragen.find((v) => v.doe === 'weg')).toMatchObject({ tool: 'computers', naam: 'codex' })
})

test('Codex koppelen: blijft af van een andere koppeling, en zet alles terug als Codex het niet snapt', async ($, on) => {
  const { s, mens, tool } = await opzet($, on, { codex: { heeftLobby: true } })
  s.bestanden.set(CONFIG, EIGEN_CONFIG)
  await mens('koppel codex')
  expect(await tool('lobby', { doe: 'codex_koppelen' })).toContain('niets veranderd')
  expect(s.gevraagd).toEqual([])
  expect(s.bestanden.get(CONFIG)).toBe(EIGEN_CONFIG)
})

test('Codex koppelen: kan Codex zijn instellingen daarna niet lezen, dan staat alles weer zoals het was', async ($, on) => {
  const { s, mens, tool } = await opzet($, on, { codex: { kapot: true } })
  s.bestanden.set(CONFIG, EIGEN_CONFIG)
  s.meedoen = () => ({ ok: true, sleutel: 'lob_vancodex', wie: 'ben', lobby: null })
  s.computers = 'De computers van je gebruiker:\n- codex (deze), nu, Codex'
  s.keuzes = ['Ja, koppel Codex']
  await mens('koppel codex')
  expect(await tool('lobby', { doe: 'codex_koppelen' })).toContain('weer zoals het was')
  expect(s.bestanden.get(CONFIG)).toBe(EIGEN_CONFIG)
  expect(s.bestanden.has(SLEUTELBESTAND)).toBe(false)
  expect(s.vragen.find((v) => v.doe === 'weg')).toMatchObject({ naam: 'codex' })
})

test('Codex loskoppelen zonder wijzigingen geeft letterlijk het oude bestand, ook zonder regel aan het eind', async ($, on) => {
  const { s, mens, tool } = await opzet($, on, { codex: {} })
  s.meedoen = () => ({ ok: true, sleutel: 'lob_vancodex', wie: 'ben', lobby: null })
  s.computers = 'De computers van je gebruiker:\n- codex (deze), nu, Codex'
  await mens('koppel codex, en weer los')
  for (const eigen of [EIGEN_CONFIG, 'model = "iets"', '']) {
    s.bestanden.set(CONFIG, eigen)
    s.keuzes = ['Ja, koppel Codex', 'Ja, loskoppelen']
    await tool('lobby', { doe: 'codex_koppelen' })
    await tool('lobby', { doe: 'codex_ontkoppelen' })
    // Stond er geen regeleinde, dan komt dat erbij.
    expect(s.bestanden.get(CONFIG)).toBe(eigen && !eigen.endsWith('\n') ? `${eigen}\n` : eigen)
  }
})

test('Codex heeft een eigen regel in het menu, alleen bij wie het heeft', async ($, on) => {
  const { s, typ } = await opzet($, on, { codex: { er: false } })
  const lobby = { id: 'abcd2345', naam: 'Folder', rol: 'eigenaar' }
  s.menu = { wie: 'ben', host: true, lobbys: [lobby] }
  // De keuzes van elk venster dat voorbijkomt, zonder de vraag erboven.
  const vensters = async (...keuzes: string[]) => {
    s.gevraagd = []
    s.keuzes = keuzes
    await typ()
    return s.gevraagd.map((v) => v.slice(1))
  }
  const kop = 'Hoe staat het ervoor?'
  expect((await vensters('Iemand uitnodigen'))[0]).toEqual([kop, 'Iemand uitnodigen', 'Stoppen in deze chat', 'Andere lobby'])
  s.bestanden.set(APPCODEX, 'programma')
  expect(await vensters('Iemand uitnodigen')).toEqual([
    [kop, 'Iemand uitnodigen', 'Codex koppelen', 'Andere lobby of stoppen'], ['Iemand anders', 'Mijn andere computer']])
  s.bestanden.set(CONFIG, '# >>> lobby: toegevoegd door de lobby-plugin van Claude. Weghalen: /lobby, Codex loskoppelen.\n# <<< lobby\n')
  lobby.rol = 'meepraten'
  expect(await vensters('Andere lobby of stoppen', 'Stoppen in deze chat')).toEqual([
    [kop, 'Mijn andere computer', 'Codex loskoppelen', 'Andere lobby of stoppen'], ['Andere lobby', 'Stoppen in deze chat']])
})
