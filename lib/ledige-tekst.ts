/** Teksten på datokortet. */
export function ledigeTekst(antal: number): string {
  return antal === 1 ? "1 billet tilbage" : `${antal} billetter tilbage`;
}
