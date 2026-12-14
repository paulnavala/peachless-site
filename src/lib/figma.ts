// Figma links for the prototype block.
//
// Prototypes and design files embed through Embed Kit 2.0 (embed.figma.com).
// The old www.figma.com/embed wrapper is refused in a frame. A prototype opens
// clean: no Figma UI, no flows sidebar, no hotspot hints, scaled to fit.
// Figma Make files can't be embedded at all (their pages forbid framing), so
// they get no embed URL and the block links out to Figma instead. When the
// site draws its own phone or browser window around the prototype, Figma's
// device frame is left out, so there is never a phone inside a phone.

const EMBEDDABLE = new Set(['proto', 'design']);
/** Parameters of a share link that mean nothing in an embed. */
const DROPPED = new Set(['t', 'p', 'embed_host', 'embed-host', 'fullscreen']);

export function figmaEmbed(url: string, { host = 'peachless', deviceFrame = true } = {}): string | undefined {
  let link: URL;
  try {
    link = new URL(url);
  } catch {
    return undefined;
  }
  if (link.hostname !== 'figma.com' && !link.hostname.endsWith('.figma.com')) return undefined;
  const kind = link.pathname.split('/')[1] ?? '';
  if (!EMBEDDABLE.has(kind)) return undefined;

  const embed = new URL(link.pathname, 'https://embed.figma.com');
  link.searchParams.forEach((value, key) => {
    if (!DROPPED.has(key)) embed.searchParams.set(key, value);
  });
  embed.searchParams.set('embed-host', host);
  if (kind === 'proto') {
    embed.searchParams.set('hide-ui', '1');
    embed.searchParams.set('show-proto-sidebar', '0');
    embed.searchParams.set('hotspot-hints', 'false');
    embed.searchParams.set('footer', 'false');
    if (deviceFrame) {
      if (!embed.searchParams.has('scaling')) embed.searchParams.set('scaling', 'scale-down');
    } else {
      // Inside the site's own frame the screen fills the frame's width.
      embed.searchParams.set('device-frame', 'false');
      embed.searchParams.set('scaling', 'scale-down-width');
      embed.searchParams.delete('content-scaling');
    }
  }
  return embed.toString();
}
