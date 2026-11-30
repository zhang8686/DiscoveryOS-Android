// Test-only harness: ask 4d4y for a later board page and print what came back, so a test can
// inspect the request the reader's infinite scroll actually makes.
import { mount, signal, Text, View } from "nsh";
import { loadPosts } from "./forum";

const result = signal("running");

void loadPosts("6", 2, "lastpost")
  .then((rows) => result.set(`posts:${rows.length}`))
  .catch((error) => result.set(`error:${String(error)}`));

export default function PaginationHarness() {
  return (
    <View><Text>{result()}</Text></View>
  );
}

mount(PaginationHarness);
