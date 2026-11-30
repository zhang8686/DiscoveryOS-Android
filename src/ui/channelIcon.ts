import type { IconName } from "./lineIcons";

const EXACT = new Map<string, IconName>([
  ["Buy & Sell 交易服务区", "tag"],
  ["Discovery", "telescope"],
  ["随笔与个人文集", "pencil"],
  ["Geek Talks · 奇客怪谈", "geek"],
  ["Smartphone", "phone"],
  ["iPhone, iPod Touch，iPad", "apple"],
  ["Android, Chrome, & Google", "robot"],
  ["PalmOS ，Treo", "palm"],
  ["麦客爱苹果", "apple"],
  ["Windows Mobile，PocketPC，HPC", "windows"],
  ["DC,NB,MP3,Gadgets...", "headphones"],
  ["意欲蔓延", "thought"],
  ["吃喝玩乐", "bowl"],
  ["La Femme", "lipstick"],
  ["Palm芝麻宝典", "phone"],
  ["Joggler", "phone"],
  ["已完成交易", "tag"],
  ["只讨论2.0", "chat"],
  ["俄乌战争", "thought"],
  ["Plain", "chat"],
  ["DC,NB", "headphones"],
  ["时事", "thought"],
  // Chiphell's boards. The skin gives every row the same fallback bubble otherwise, which made
  // the board manager look like a list of identical chats.
  ["自由水世界2024", "bubble"],
  ["交易区", "tag"],
  ["电脑讨论(新)", "monitor"],
  ["新品\"纽斯\"", "news"],
  ["原创分享(新)", "pencil"],
  ["家居", "home"],
  ["相关讨论", "chat"],
  ["勋章申请区", "medal"],
  ["iGame Mini 桌搭\"小钢炮\"装机赛", "game"],
  ["大恶魔的Blog", "pencil"],
  ["建议意见及投诉", "mail"],
  ["举报专区", "flag"],
  ["活动区归档", "archive"],
]);

const KEYWORDS: [string, IconName][] = [
  ["Buy & Sell", "tag"], ["交易", "tag"],
  ["Discovery", "telescope"],
  ["Geek", "geek"], ["奇客", "geek"],
  ["iPhone", "apple"], ["iPad", "apple"], ["苹果", "apple"],
  ["Android", "robot"], ["Google", "robot"],
  ["Smartphone", "phone"], ["Palm", "palm"], ["Treo", "palm"], ["手机", "phone"],
  ["Windows", "windows"], ["PocketPC", "windows"],
  ["DC,NB", "headphones"], ["MP3", "headphones"], ["Gadgets", "headphones"],
  ["随笔", "pencil"], ["文集", "pencil"],
  ["意欲", "thought"], ["电影", "thought"],
  ["吃喝", "bowl"], ["美食", "bowl"],
  ["Femme", "lipstick"],
  ["水世界", "bubble"], ["水区", "bubble"],
  ["电脑", "monitor"], ["硬件", "monitor"],
  ["装机", "game"], ["桌搭", "game"],
  ["新品", "news"], ["纽斯", "news"], ["新闻", "news"],
  ["原创", "pencil"], ["分享", "pencil"], ["Blog", "pencil"],
  ["家居", "home"], ["装修", "home"],
  ["勋章", "medal"],
  ["建议", "mail"], ["意见", "mail"],
  ["投诉", "flag"], ["举报", "flag"],
  ["归档", "archive"],
];

/** The line icon for a channel, by its title. */
export function channelIcon(title: string): IconName {
  const exact = EXACT.get(title);
  if (exact) return exact;
  for (const [word, icon] of KEYWORDS) if (title.includes(word)) return icon;
  return "chat";
}
