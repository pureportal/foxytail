declare module "foliate-js/view.js" {
  export type FoliateTocItem = { label?: string; href?: string; subitems?: FoliateTocItem[] };
  export type FoliateLocation = {
    fraction: number;
    cfi: string;
    location?: { current: number; next: number; total: number };
    time?: { section: number; total: number };
    tocItem?: { label?: string; href?: string } | null;
    pageItem?: { label?: string } | null;
  };
  export type FoliateRenderer = HTMLElement & {
    setStyles?: (css: string) => void;
    next: () => Promise<void>;
    prev: () => Promise<void>;
  };
  export type FoliateBook = {
    dir?: string;
    toc?: FoliateTocItem[];
    metadata?: { title?: unknown; language?: unknown };
  };
  export class View extends HTMLElement {
    book: FoliateBook;
    renderer: FoliateRenderer;
    open(file: File | Blob): Promise<void>;
    init(options: { lastLocation?: string; showTextStart?: boolean }): Promise<void>;
    close(): void;
    goTo(target: string | number): Promise<unknown>;
    goToFraction(fraction: number): Promise<void>;
    goLeft(): Promise<void>;
    goRight(): Promise<void>;
    next(distance?: number): Promise<void>;
    prev(distance?: number): Promise<void>;
  }
}
