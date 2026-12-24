// Wat deze plugin bij een gesprek bewaart: bij welke lobby de chat hoort, en of de uitnodiging van de knop is afgehandeld. Nooit een sleutel.
declare module 'claude-code' {
  interface PluginState {
    lobby: { koppeling: { hub: string; lobby: string; naam: string; sessie: string } | null; gevraagd: boolean }
  }
}
