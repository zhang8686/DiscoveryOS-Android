# nsh 0.7.2 运行时补丁：正文任意选字（Android）

本目录是 `nsh 0.7.2 (0c29b5e)` 运行时 Java 层的三个打过补丁的源文件，以及编译出的 `classes.dex`。
用途：让 App 正文 `TextView selectable` 能**逐字选中任何字符**（含拖手柄跨行），而不是只能整行。

App 侧不需要任何改动：`src/ui/Thread.tsx` 的正文一直是

```tsx
<TextView html={drawnBody(item())} selectable={true} styles={{ root: { selectionColor: "#4285F4", ... } }} />
```

## 补的是什么

Android 上正文交给排版时是 `PrecomputedText`，中间行的插入点几何会「塌陷」：
一行里每个字符的 caret 横坐标都回同一个值（行首或行右端），于是

- 长按只能命中整行；
- 拖手柄时端点只能贴在行首/行尾；
- 高亮要么是空的、要么铺满整行。

只有段落的最后一行不受影响 —— 这正是「最后一行能任意选、其他行只能整行」的来源。

补丁（与 v1.2.2 正式版 `TextLayouts` / `TextBox` / `SelectableView` 相同）：

| 文件 | 改动 |
| --- | --- |
| `TextLayouts.java` | 新增 `collapsedCarets` / `collapsedText` / `caretX` / `advanceX` / `lineStretch` / `selectionPath` / `offsetByAdvances`；`hitTest` 改用 `offsetOnLine`；`justify` 在 API 35 用 `INTER_CHARACTER`（中文两端对齐） |
| `TextBox.java` | 新增 `measuredFor/measured` + `measuredText()`；高亮、`onGetContentRect`、两端手柄改用 `TextLayouts.selectionPath` / `caretX` |
| `SelectableView.java` | 命中框取 `max(content*, layout)`；手柄用 `caretX`；工具栏矩形用 `selectionPath`；长按后沿父链 `requestDisallowInterceptTouchEvent` |

## 重建方法

```sh
# 1) 取 0.7.2 源码
curl -sL -o nsh.tar.gz https://github.com/longbridge/nsh/archive/0c29b5e.tar.gz && tar xzf nsh.tar.gz
# 2) 用本目录三个文件覆盖 crates/nsh-platform-android/java/com/longbridge/nsh/ 下同名文件
# 3) 编译（JDK 17 + android-35/android.jar）
javac -encoding UTF-8 -source 8 -target 8 \
  -classpath <sdk>/platforms/android-35/android.jar -d classes @sources.txt
# 4) dex（build-tools 35.0.0）
jar cf classes.jar -C classes . && d8 --release --min-api 26 --output . classes.jar
```

把生成的 `classes.dex` 替换进 APK 的 `classes.dex`，再 `zipalign -P 16 -f 4` + `apksigner`（v2/v3）即可。
`classes.dex` 已附在本目录：591,000 B，md5 `c03c56620012bfd52dc45aef77c763f7`。
