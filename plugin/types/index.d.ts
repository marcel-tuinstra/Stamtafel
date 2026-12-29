// Wat deze plugin bij een gesprek bewaart: bij welke lobby de chat hoort, of de uitnodiging van de knop is afgehandeld, en welke
// nieuwe computer nog in beeld moet. Nooit een sleutel.
declare module 'claude-code' {
  interface PluginState {
    lobby: { koppeling: { hub: string; lobby: string; naam: string; sessie: string } | null; gevraagd: boolean; nieuweComputer: { hub: string; id: string; naam: string } | null }
  }
}
