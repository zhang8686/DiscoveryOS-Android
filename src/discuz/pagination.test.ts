import { expect, open, test } from "nsh/test";

// Discuz 7.2 on 4d4y serves page 2 of `filter=2592000` with no thread rows at all, while the
// same page without the month filter is full. One parsed row is enough to exercise the query.
const pageHtml = `<html><body><table><tr><td class="author">
<a href="space.php?uid=1">作者</a>
</td><td><span><a href="viewthread.php?tid=123">第二页帖子</a></span></td>
<td class="nums"><strong>1</strong>/<em>2</em></td></tr></table></body></html>`;

test("4d4y board paging asks for page 2 without the month filter", async () => {
  const app = await open("./paginationHarness.tsx", {
    network: {
      "GET https://www.4d4y.com/forum/forumdisplay.php*": { body: pageHtml },
    },
  });
  await app.waitUntil(() => app.texts().some((t) => t.startsWith("posts:")));
  const calls = app.requests().filter((r) => r.url.includes("forumdisplay.php"));
  expect(calls.length).toBe(1);
  expect(calls[0].url).toContain("page=2");
  // `filter=2592000` made every page after the first come back empty on 4d4y.
  expect(calls[0].url).not.toContain("filter=");
});
