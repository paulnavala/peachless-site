import { computed, defineComponent, h, nextTick, onBeforeUnmount, onMounted, ref, type PropType } from 'vue';
import BeforeAfterSlider from './BeforeAfterSlider';
import { lockScroll, trapFocus } from '../../lib/dom';
import { dealColumns } from '../../lib/masonry';
import '../../styles/components/photo-gallery.css';

export interface PhotoItem {
  id: string;
  title: string;
  alt: string;
  caption?: string;
  location?: string;
  /** Where it was taken, as the caption says it: "Bruges, Belgium". */
  place?: string;
  /** The country's slug (placeSlug); photos with no country share one group. */
  group: string;
  src: string; // grid image
  srcset: string; // WebP
  avifSrcset?: string;
  width: number; // grid image's intrinsic size, so tiles never reflow
  height: number;
  modalAfter: string; // large image for the lightbox
  modalBefore?: string;
}

export interface PlaceGroup {
  slug: string;
  name: string;
  count: number;
  cover: { src: string; srcset: string };
}

export interface GalleryStats {
  photos: number;
  countries: number;
  cities: number;
}

// A caption line plus the gap below a photo, as a fraction of the column width.
const CAPTION_ALLOWANCE = 0.18;
// Matches the grid columns in photo-gallery.css.
const GRID_SIZES = '(min-width: 64em) 24rem, (min-width: 36em) 45vw, 92vw';

const icon = (d: string) =>
  h(
    'svg',
    { viewBox: '0 0 24 24', width: 22, height: 22, fill: 'none', stroke: 'currentColor', 'stroke-width': 1.5, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' },
    [h('path', { d })]
  );

/**
 * Masonry photo grid with a lightbox; edited photos open as a before/after
 * comparison. Columns come from CSS; the grid is reordered so reading order
 * runs across rows. The lightbox keeps Back-button support (it pushes a
 * history entry), restores focus and scroll, and guards against the races of
 * rapid arrow presses while large images are still loading.
 */
export default defineComponent({
  name: 'PhotographyGallery',
  props: {
    items: { type: Array as PropType<PhotoItem[]>, default: () => [] },
    places: { type: Array as PropType<PlaceGroup[]>, default: () => [] },
    stats: { type: Object as PropType<GalleryStats | null>, default: null },
  },
  setup(props) {
    const listRef = ref<HTMLElement | null>(null);
    const modalOpen = ref(false);
    const activeIndex = ref(-1);
    const modalRatio = ref(1);
    const colCount = ref(1);
    let lastFocusEl: HTMLElement | null = null;
    let lastScrollY = 0;
    let releaseFocusTrap: (() => void) | null = null;
    let unlockScroll: (() => void) | null = null;
    // History bookkeeping: opening pushes a {pgModal:true} entry; closing with
    // Escape/× consumes it with history.back(), unless the close itself came
    // from a Back press (the browser already consumed it).
    let historyStatePushed = false;
    let closingFromPopstate = false;
    // Bumped by every open and close: an openModal whose preload is overtaken
    // (rapid arrows, another tile, a close) drops its stale result.
    let openSeq = 0;
    // Photo an in-flight openModal is preloading; arrows step on from here.
    let pendingIndex: number | null = null;
    let swipeStart: { x: number; y: number; id: number } | null = null;

    // The country being shown ('' for every photograph). It lives in the address
    // (?place=malta), so a country can be shared and the home page can link to it.
    const place = ref('');
    const items = computed(() => (place.value ? props.items.filter((item) => item.group === place.value) : props.items));
    const placeName = computed(() => props.places.find((p) => p.slug === place.value)?.name ?? '');
    const galleryHead = ref<HTMLElement | null>(null);

    function choosePlace(slug: string) {
      if (modalOpen.value) return;
      place.value = slug === place.value ? '' : slug;
      const url = new URL(window.location.href);
      if (place.value) url.searchParams.set('place', place.value);
      else url.searchParams.delete('place');
      history.replaceState(history.state, '', url);
      nextTick(() => {
        readColumns();
        const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        galleryHead.value?.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' });
      });
    }
    const count = computed(() => items.value.length);

    // Left alone, CSS columns balance by height and reshuffle the order. Deal
    // the photos into columns here instead (their heights are known from the
    // aspect ratios) and force a break before each column's first photo, so
    // the first row reads in order and the columns end level.
    const ordered = computed(() => {
      const heights = items.value.map((item) => item.height / item.width + CAPTION_ALLOWANCE);
      return dealColumns(heights, colCount.value).flatMap((column, c) =>
        column.map((index, i) => ({ item: items.value[index], index, columnStart: c > 0 && i === 0 }))
      );
    });

    const readColumns = () => {
      const el = listRef.value;
      if (!el) return;
      const n = parseInt(getComputedStyle(el).columnCount, 10);
      colCount.value = Number.isFinite(n) && n > 0 ? n : 1;
    };

    // `trigger`: the tile that opened the lightbox, which gets focus back on
    // close. Not simply activeElement: Safari doesn't focus buttons on click.
    async function openModal(index: number, trigger?: HTMLElement) {
      const item = items.value[index];
      if (!item) return;
      const seq = ++openSeq;
      pendingIndex = index;
      if (!modalOpen.value) {
        lastScrollY = window.scrollY;
        lastFocusEl = trigger ?? (document.activeElement as HTMLElement | null);
      }

      // Preload before swapping, so the photo and its box change together.
      const urls = [item.modalAfter, item.modalBefore].filter(Boolean) as string[];
      const dims: { w: number; h: number }[] = [];
      const ratio = () => {
        if (!dims.length) return null;
        const small = dims.reduce((a, b) => (a.w * a.h <= b.w * b.h ? a : b));
        return small.w / small.h;
      };
      const loaded = Promise.all(
        urls.map(
          (src) =>
            new Promise<void>((resolve) => {
              const img = new Image();
              img.decoding = 'async';
              img.onload = () => {
                if (img.naturalWidth && img.naturalHeight) dims.push({ w: img.naturalWidth, h: img.naturalHeight });
                resolve();
              };
              img.onerror = () => resolve();
              img.src = src;
            })
        )
      );
      await Promise.race([loaded, new Promise<void>((resolve) => setTimeout(resolve, 400))]);
      if (seq !== openSeq) return;
      pendingIndex = null;
      activeIndex.value = index;
      // Until the real size is known, use the grid image's ratio — never a
      // square placeholder box.
      modalRatio.value = ratio() ?? item.width / item.height;
      if (!dims.length) {
        void loaded.then(() => {
          const r = ratio();
          if (r && seq === openSeq) modalRatio.value = r;
        });
      }

      if (!modalOpen.value) {
        modalOpen.value = true;
        unlockScroll = lockScroll('dark');
        document.body.classList.add('pg-modal-open');
        try {
          history.pushState({ pgModal: true }, '', window.location.href);
          historyStatePushed = true;
        } catch {
          /* ignore */
        }
      }

      void nextTick(() => {
        releaseFocusTrap?.();
        const modalEl = document.querySelector<HTMLElement>('.pg-modal');
        if (!modalEl) return;
        if (!modalEl.contains(document.activeElement)) modalEl.querySelector<HTMLElement>('.pg-modal__close')?.focus();
        releaseFocusTrap = trapFocus(modalEl, 'button, [href], [tabindex]:not([tabindex="-1"])');
      });
    }

    const prefetched = new Set<number>();
    function prefetch(index: number) {
      if (prefetched.has(index)) return;
      prefetched.add(index);
      const item = items.value[index];
      for (const src of [item?.modalAfter, item?.modalBefore]) {
        if (!src) continue;
        const link = document.createElement('link');
        link.rel = 'prefetch';
        link.as = 'image';
        link.href = src;
        document.head.appendChild(link);
      }
    }

    function closeModal() {
      openSeq++;
      pendingIndex = null;
      if (!modalOpen.value) return;
      releaseFocusTrap?.();
      releaseFocusTrap = null;
      modalOpen.value = false;
      // activeIndex stays: the last photo fades out with the lightbox.
      unlockScroll?.();
      unlockScroll = null;
      document.body.classList.remove('pg-modal-open');
      if (historyStatePushed && !closingFromPopstate) {
        historyStatePushed = false;
        try {
          if ((history.state as { pgModal?: boolean } | null)?.pgModal) history.back();
        } catch {
          /* ignore */
        }
      } else {
        historyStatePushed = false;
      }
      requestAnimationFrame(() => {
        window.scrollTo({ top: lastScrollY });
        lastFocusEl?.focus({ preventScroll: true });
      });
    }

    const onPopState = () => {
      if (!modalOpen.value) return;
      closingFromPopstate = true;
      closeModal();
      closingFromPopstate = false;
    };

    const step = (delta: number) => {
      const from = pendingIndex ?? activeIndex.value;
      if (from < 0) return;
      void openModal((from + delta + count.value) % count.value);
    };

    function onKeydown(e: KeyboardEvent) {
      if (!modalOpen.value) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        closeModal();
        return;
      }
      // The before/after slider owns the arrow keys while it has focus.
      if ((e.target as HTMLElement)?.closest?.('.image-compare')) return;
      if (e.key === 'ArrowRight') {
        e.preventDefault();
        step(1);
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        step(-1);
      }
    }

    // Swipe between photos on touch screens (not on the comparison slider).
    const onStagePointerDown = (e: PointerEvent) => {
      if (e.pointerType === 'mouse' || (e.target as HTMLElement).closest('.image-compare')) return;
      swipeStart = { x: e.clientX, y: e.clientY, id: e.pointerId };
    };
    const onStagePointerUp = (e: PointerEvent) => {
      if (!swipeStart || swipeStart.id !== e.pointerId) return;
      const dx = e.clientX - swipeStart.x;
      const dy = e.clientY - swipeStart.y;
      swipeStart = null;
      if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy)) step(dx < 0 ? 1 : -1);
    };

    let resizeObserver: ResizeObserver | null = null;
    onMounted(() => {
      const wanted = new URLSearchParams(window.location.search).get('place');
      if (wanted && props.places.some((p) => p.slug === wanted)) {
        place.value = wanted;
        // Arriving for one country (from a link on the home page): go straight to its photographs.
        nextTick(() => galleryHead.value?.scrollIntoView({ block: 'start' }));
      }
      readColumns();
      resizeObserver = new ResizeObserver(() => requestAnimationFrame(readColumns));
      if (listRef.value) resizeObserver.observe(listRef.value);
      window.addEventListener('keydown', onKeydown);
      window.addEventListener('popstate', onPopState);
    });
    onBeforeUnmount(() => {
      openSeq++;
      resizeObserver?.disconnect();
      window.removeEventListener('keydown', onKeydown);
      window.removeEventListener('popstate', onPopState);
      releaseFocusTrap?.();
      unlockScroll?.();
    });

    // Arrow keys on the grid move between tiles in gallery order.
    function onTileKeydown(e: KeyboardEvent, index: number) {
      if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft' && e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
      const list = Array.from(listRef.value?.querySelectorAll<HTMLElement>('.pg-masonry__media') ?? []);
      const current = e.currentTarget as HTMLElement;
      if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
        const target = index + (e.key === 'ArrowRight' ? 1 : -1);
        const j = ordered.value.findIndex((o) => o.index === target);
        if (j !== -1) {
          e.preventDefault();
          list[j]?.focus();
        }
        return;
      }
      const r = current.getBoundingClientRect();
      const down = e.key === 'ArrowDown';
      let best: HTMLElement | null = null;
      let bestDist = Infinity;
      for (const el of list) {
        if (el === current) continue;
        const rr = el.getBoundingClientRect();
        const dy = down ? rr.top - r.bottom : r.top - rr.bottom;
        if (dy < -4) continue;
        const dist = dy + Math.abs(rr.left - r.left) * 2;
        if (dist < bestDist) {
          bestDist = dist;
          best = el;
        }
      }
      if (best) {
        e.preventDefault();
        best.focus();
      }
    }

    return () => {
      const grid = h(
        'ul',
        { ref: listRef, class: 'pg-masonry', role: 'list' },
        ordered.value.map(({ item, index, columnStart }) =>
          h('li', { key: item.id, class: ['pg-masonry__item', columnStart && 'pg-masonry__item--column-start'] }, [
            h('figure', { class: 'pg-masonry__figure' }, [
              h(
                'button',
                {
                  type: 'button',
                  class: 'pg-masonry__media',
                  'aria-haspopup': 'dialog',
                  // The photo (the first child) opens like a window as it scrolls
                  // in; the button itself holds still (src/styles/motion.css).
                  'data-scroll': 'unveil',
                  // The pointer's label (src/lib/cursor-label.ts).
                  'data-cursor': item.modalBefore ? 'Compare' : 'Open',
                  onMouseenter: () => prefetch(index),
                  onFocus: () => prefetch(index),
                  onKeydown: (e: KeyboardEvent) => onTileKeydown(e, index),
                  // click (not mouseup): only the primary button opens the lightbox
                  onClick: (e: MouseEvent) => openModal(index, e.currentTarget as HTMLElement),
                },
                [
                  h('picture', [
                    item.avifSrcset && h('source', { type: 'image/avif', srcset: item.avifSrcset, sizes: GRID_SIZES }),
                    h('img', {
                      class: 'pg-masonry__img',
                      src: item.src,
                      srcset: item.srcset,
                      sizes: GRID_SIZES,
                      width: item.width,
                      height: item.height,
                      alt: item.alt,
                      decoding: 'async',
                      // The first photo is the page's largest paint; the rest
                      // load as they near the viewport.
                      loading: index === 0 ? 'eager' : 'lazy',
                      fetchpriority: index === 0 ? 'high' : undefined,
                    }),
                  ]),
                  item.modalBefore && h('span', { class: 'pg-masonry__tag' }, 'Before / After'),
                  h('span', { class: 'sr-only' }, ' — open full screen'),
                ]
              ),
              h('figcaption', { class: 'pg-masonry__caption' }, [
                h('span', { class: 'pg-masonry__title' }, item.title),
                item.place && h('span', { class: 'pg-masonry__location' }, item.place),
              ]),
            ]),
          ])
        )
      );

      const active = activeIndex.value >= 0 ? items.value[activeIndex.value] : null;
      const modal = h(
        'div',
        {
          class: 'pg-modal',
          hidden: !modalOpen.value,
          'aria-hidden': String(!modalOpen.value),
          role: 'dialog',
          'aria-modal': 'true',
          'aria-labelledby': 'pg-modal-title',
        },
        [
          h('div', { class: 'pg-modal__backdrop', onClick: closeModal }),
          h('div', { class: 'pg-modal__bar' }, [
            h('p', { class: 'pg-modal__meta', role: 'status' }, [
              h('span', { class: 'pg-modal__count' }, active ? `${activeIndex.value + 1} / ${count.value}` : ''),
              h('span', { id: 'pg-modal-title', class: 'pg-modal__title' }, active?.title ?? 'Photo'),
              active?.place && h('span', { class: 'pg-modal__location' }, active.place),
            ]),
            h('button', { class: 'pg-modal__close', type: 'button', 'aria-label': 'Close', onClick: closeModal }, icon('M6 6l12 12M18 6 6 18')),
          ]),
          h('div', { class: 'pg-modal__stage', onPointerdown: onStagePointerDown, onPointerup: onStagePointerUp }, [
            h('button', { class: 'pg-modal__nav pg-modal__nav--prev', type: 'button', 'aria-label': 'Previous photo', onClick: () => step(-1) }, icon('M15 18l-6-6 6-6')),
            h(
              'div',
              { class: 'pg-modal__view', style: `--m-ratio: ${modalRatio.value}` },
              active
                ? [
                    active.modalBefore
                      ? h(BeforeAfterSlider, { key: active.id, afterSrc: active.modalAfter, beforeSrc: active.modalBefore, alt: active.alt })
                      : h('img', { key: active.id, class: 'pg-modal__img', alt: active.alt, src: active.modalAfter }),
                  ]
                : []
            ),
            h('button', { class: 'pg-modal__nav pg-modal__nav--next', type: 'button', 'aria-label': 'Next photo', onClick: () => step(1) }, icon('M9 18l6-6-6-6')),
          ]),
          active?.caption && h('p', { class: 'pg-modal__caption' }, active.caption),
        ]
      );

      const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
      const stats =
        props.stats &&
        h('ul', { class: 'pg-stats', role: 'list' }, [
          h('li', [h('span', { class: 'pg-stats__n' }, String(props.stats.photos)), ' photographs']),
          h('li', [h('span', { class: 'pg-stats__n' }, String(props.stats.countries)), ' countries']),
          h('li', [h('span', { class: 'pg-stats__n' }, String(props.stats.cities)), ' towns and cities']),
        ]);
      const browse =
        props.places.length > 1 &&
        h('div', { class: 'pg-places' }, [
          h('div', { class: 'pg-places__head' }, [
            h('div', [
              h('h2', { class: 'pg-places__title' }, 'Browse by place'),
              h('p', { class: 'pg-places__intro' }, 'Choose a country. Each photograph shows where it was taken.'),
            ]),
            place.value && h('button', { type: 'button', class: 'pg-places__all', onClick: () => choosePlace('') }, 'Show every photograph'),
          ]),
          h(
            'ul',
            { class: 'pg-places__grid', role: 'list' },
            props.places.map((p) =>
              h('li', { key: p.slug }, [
                h(
                  'button',
                  { type: 'button', class: 'pg-place', 'aria-pressed': String(place.value === p.slug), onClick: () => choosePlace(p.slug) },
                  [
                    h('img', { class: 'pg-place__img', src: p.cover.src, srcset: p.cover.srcset, sizes: '12rem', alt: '', loading: 'lazy', decoding: 'async' }),
                    h('span', { class: 'pg-place__name' }, p.name),
                    h('span', { class: 'pg-place__count' }, plural(p.count, 'photo')),
                  ]
                ),
              ])
            )
          ),
        ]);
      const head = h('div', { ref: galleryHead, class: 'pg-head' }, [
        h('p', { class: 'pg-head__kicker' }, place.value ? 'Photographed in' : 'Every photograph'),
        h('h2', { class: 'pg-head__title' }, place.value ? placeName.value : 'All places'),
        h('p', { class: 'pg-head__count', role: 'status' }, plural(count.value, 'photograph')),
      ]);

      return h('div', { class: 'pg' }, [stats, browse, head, grid, modal]);
    };
  },
});
