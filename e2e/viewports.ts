/** The screens the browser tests run at. Read by `playwright.config.ts` and, through `fixtures.ts`, the specs. */
export const VIEWPORTS = {
  desktop: { viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1, isMobile: false, hasTouch: false },
  /** An iPhone-sized screen: touch, and three device pixels to the CSS pixel. */
  phone: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true },
  /** A tablet held upright. */
  tablet: { viewport: { width: 768, height: 1024 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true },
}
