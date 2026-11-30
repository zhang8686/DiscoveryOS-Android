import { currentSite, type Site } from "./site";

// 4d4y serves its faces from a picture host; Chiphell keeps them in the forum's own `data/avatar`
// folder (its pages link `./data/avatar/…`), so each site has its own address.
const AVATAR_BASE = {
  "4d4y": "https://img02.4d4y.com/forum/uc_server/data/avatar/",
  // The board's own pages use https and targetSdk 35 blocks cleartext image loads.
  chiphell: "https://www.chiphell.com/data/avatar/",
} as const;

/** `undefined` when the row has no usable numeric uid. `site` decides the address's host; a
 *  Chiphell row's face is drawn from its own board, not from 4d4y's picture host. */
export function avatarUrlForUid(uid?: string, site: Site = currentSite()): string | undefined {
  if (!uid || !/^\d+$/.test(uid)) return undefined;
  const n = uid.padStart(9, "0").slice(-9);
  return `${AVATAR_BASE[site]}${n.slice(0, 3)}/${n.slice(3, 5)}/${n.slice(5, 7)}/${n.slice(7, 9)}_avatar_small.jpg`;
}
