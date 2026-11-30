/**
 * Geometry of the sign-in sheet's header, shared by the chrome (WebLogin) and the page frame
 * (WebBridge). They must agree to the point: the frame is positioned at `LOGIN_HEADER_H`, and a
 * header that is one line taller than the constant leaves the page starting under the buttons.
 *
 * `LOGIN_TOP_INSET` is the status bar: the sheet is an absolute layer at `top: 0` inside a root
 * whose `env(safe-area-inset-top)` resolves to 0 on this runtime (the field screenshot shows the
 * title drawn over the clock and the battery), so the inset is added here instead.
 */
export const LOGIN_TOP_INSET = 26;
/** Two rows: title + status, then the buttons. */
export const LOGIN_HEADER_H = LOGIN_TOP_INSET + 76;
