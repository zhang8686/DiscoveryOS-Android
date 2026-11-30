import type { Site } from "../discuz/site";

/**
 * Chiphell names some of the same facts differently, and the card should repeat the forum's own
 * words: a member reading "威望" on a Chiphell card would look for a number the site does not
 * show — Chiphell calls that 邪恶指数, and its 帖子 is its 回帖数. 4d4y keeps its labels.
 */
const CHIPHELL: Record<string, string> = {
  注册日期: "注册时间",
  上次访问: "最后访问",
  最后发表: "上次发表",
  帖子数: "回帖数",
  帖子级别: "用户级别",
  威望: "邪恶指数",
};

export function profileLabel(label: string, site: Site): string {
  return site === "chiphell" ? (CHIPHELL[label] ?? label) : label;
}
