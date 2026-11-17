// A full-page navigation, kept in one place so tests can replace it (jsdom cannot navigate).
export const goTo = (url: string): void => { window.location.assign(url); };
