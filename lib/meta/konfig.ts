// Pixel-id'et (Metas datasæt). Uden META_PIXEL_ID er hele Meta-delen slået fra: intet banner, ingen pixel, intet til Meta.
export function metaPixelId(): string | null {
  return (process.env.META_PIXEL_ID ?? "").trim() || null;
}
