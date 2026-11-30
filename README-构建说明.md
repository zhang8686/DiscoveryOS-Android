# DiscoveryOSX · 正式版源码（v1.3.1）

基于 zhang8686/DiscoveryOS-Android（nsh TSX 自绘运行时），整合 4D4Y 与 Chiphell 双站。
正式版配置：包名 `com.Android.DiscoveryOSX`，应用名 `DiscoveryOSX`，versionName `1.3.1`，versionCode 161；
签名沿用 v1.2.2-4 的发布证书（SHA-256 `7155e75f…2b07`，`F:/WorkBuddy/DiscoveryOS-release.jks`），可直接覆盖安装。

## 工具链（缺一不可）
- nsh v0.7.1：`nsh package` 负责打包（不是 Gradle 工程）
- JDK 17、Android SDK（build-tools 36.0.0、platforms android-35/36）
- 打包时的三个已知坑：
  1. `nsh check` 要从 registry.npmjs.org 拉类型包，证书链不通 → 改用 `tsc --noEmit -p tsconfig.json`
  2. nsh 内建组件下载同样 TLS 失败 → 手动 curl 下载
  3. `slim_apk.py --zopfli` 缺 python 模块 → 省略该参数

## 构建
```bash
export PATH=<jdk17>/bin:<android-sdk>/build-tools/35.0.0:<nsh>/bin:$PATH
export ANDROID_HOME=<android-sdk>
nsh check                             # 应 0 error
nsh test                              # 应全绿
nsh package App.tsx --target android --abi arm64-v8a \
  --keystore keystore/discoveryos-exp.jks --key-alias discoveryos \
  --keystore-password discoveryos
python3 scripts/slim_apk.py ".nsh/out/DiscoveryOSX.apk" build/unsigned.apk
# apktool d/b：注入 TLS 资源 + 正确选字 dex（见下方交付铁律）
zipalign -P 16 -f 4 build/unsigned.apk build/aligned.apk
apksigner sign --ks <发布证书 DiscoveryOS-release.jks> --ks-key-alias discoveryos \
  --ks-pass pass:<发布证书密码> --v2-signing-enabled true --v3-signing-enabled true \
  --out DiscoveryOSX-V1.3.1-release.apk build/aligned.apk
apksigner verify 最终.apk
python3 scripts/verify_apk_guard.py DiscoveryOSX-V1.3.1-release.apk
```
正式版签名：发布证书 `DiscoveryOS-release.jks`（PKCS12），alias `discoveryos`，证书 SHA-256 `7155e75f…2b07`
（**不随源码分发**，凭据在 `F:/WorkBuddy/DiscoveryOS-release-keystore.txt`）。
改 `nsh.json` 的 `build` 字段即改 versionCode，并同步改 `src/buildInfo.ts`。包名 `com.Android.DiscoveryOSX`。

## 交付铁律：正文任意选字复制（任何改动都不得丢失）
App 侧一直是 `src/ui/Thread.tsx` 的 `<TextView selectable={true} selectionColor="#4285F4">`，
真正让 Android 能逐字选中中间行的是**运行时 dex 补丁**：
`patches/nsh-0.7.2-select/classes.dex`，md5 **c03c56620012bfd52dc45aef77c763f7**。
`nsh package` 产出的 `.nsh/rust/android-release/classes.dex`（md5 02647a8d…）是官方未打补丁版，
**绝不能随包发布**：用它打包就会退回「只能整行选」，用户观感等于功能被删除（exp.36 曾发生）。

每次打包在 `apktool d -f -s -o work <unsigned.apk>` 之后、TLS 资源注入时，必须：

```bash
cp patches/nsh-0.7.2-select/classes.dex work/classes.dex
md5sum work/classes.dex     # 必须 c03c56620012bfd52dc45aef77c763f7
```

签名后必须跑交付校验（dex + TLS + bundle 一次齐全）：

```bash
python3 scripts/verify_apk_guard.py <signed.apk>
```

校验不过就不交付。补丁源码与重建方法见 `patches/nsh-0.7.2-select/README.md`。

## 双站改造要点（改动都在 src/）
- `src/discuz/site.ts`：Site=4d4y|chiphell、SITES/SITE_ORDER、siteOfChannel/siteOfThread、siteBase/absoluteOn
- `src/discuz/cookies.ts`：双 Cookie jar（两站互不污染）
- `src/discuz/encoding.ts`：按站点 charset（4d4y=gbk、chiphell=utf8）、formEncode、fetchGbRequest/postGbNoRedirect/postFormGb；`carriedByWebView`/`bridgeUrl` 决定请求走原生还是网页通道
- `src/discuz/client.ts`：HOST/base/登录路径按站点；4d4y 走 logging.php+md5，chiphell 走 member.php+明文
- `src/discuz/webBridge.ts` + `src/ui/WebBridge.tsx`：1×1 隐藏 WebView 做网络通道（共享浏览器会话、自己校验证书）
- `src/discuz/channels.ts`：只留 Discovery(fid 2)、Buy & Sell(fid 6)、自由水世界(fid 312)、交易区(fid 328)
- `src/ui/Forum.tsx`：板块栏按 SITE_ORDER 分组、登录入口按当前站点
- `src/ui/WebLogin.tsx`：站内网页登录图层（https）
- `src/ui/ChiphellLogin.tsx`：CHH 原生登录页（三条通路 + Cookie 接管）

## exp.15 起必须做的 TLS 补丁（Android 10 登录白屏根因）
www.chiphell.com 的证书链是 `www.chiphell.com → Sectigo Public Server Authentication CA DV E36 → Sectigo Public Server Authentication Root E46`。
E46 是 2021 年的新根，Android 10 的系统信任库里没有，于是原生 fetch 报
`Trust anchor for certification path not found`，WebView 握手失败后只显示系统错误页，
`evaluate()` 永远读到 `about:blank · DOM 39`。浏览器能登录是因为它信任用户 CA / 更新过根证书。

`nsh package` 生成的 APK 没有 `networkSecurityConfig`，必须在签名前用 apktool 注入：
1. `res/raw/sectigo_e46.pem` 和 `res/raw/sectigo_e46_usertrust.pem`
   - 下载：`http://crt.sectigo.com/SectigoPublicServerAuthenticationRootE46.crt`
   - 交叉签名：`http://crt.sectigo.com/SectigoPublicServerAuthenticationRootE46_USERTrust.crt`
   - 下载到的是 DER，用 `openssl x509 -inform DER -in x.crt -out x.pem` 转 PEM。
   - E46 自签根 SHA-256 应为 `c9:0f:26:f0:fb:1b:40:18:b2:22:27:51:9b:5c:a2:b5:3e:2c:a5:b3:be:5c:f1:8e:fe:1b:ef:47:38:0c:53:83`。
2. `res/xml/network_security_config.xml`：`base-config` 的 trust-anchors 写
   `system`、`user`、`@raw/sectigo_e46`、`@raw/sectigo_e46_usertrust`；
   本实验包把 `cleartextTrafficPermitted` 设为 `true`。
3. 在解码后的 `AndroidManifest.xml` 的 `<application>` 上加
   `android:networkSecurityConfig="@xml/network_security_config"`。
4. `apktool d -f -s -o work <unsigned.apk>` → 改上面三处 →
   `apktool b -f -o patched.apk work` → zipalign → apksigner（v2/v3）。
   必须在 `slim_apk.py` 之后注入，最后重新签名；旧包可直接覆盖安装（签名证书未变）。

## 渲染铁律（nsh Android 实测）
1. 根组件用 `if (cond) return <另一棵树>` **不生效**，必须改成 `position: absolute` 的图层挂在主树末尾。
2. 图层只靠 `left/top/right/bottom` 定位时，内部 `flex: 1` 子元素算不出高度 → 整页空白，**必须给 `width/height` 显式像素值**（windowSize()）。
3. WebView 拒绝明文 http（`ERR_CLEARTEXT_NOT_PERMITTED`），网页通道一律 https；原生 HTTP 栈则相反：https 报 `Trust anchor for certification path not found`，走 http。
4. `nsh.json` 的 `capabilities.webview.hosts` 只接受纯主机名，写 URL 会 `not granted`。
5. **WebView 必须自己带尺寸**：`<WebView>` 作为有尺寸父容器的子节点，不给 `style.width/height`
   就是 0 高（真机日志 `[view] webview 360x0`，父容器 `360x718`），页面拿到 0 高视口
   （`viewport=360x0 / bodyH=0`）→ 满屏白。隐藏 WebView 用 `opacity: 0 + pointerEvents: "none"`，
   不要用 1×1 帧（1×1 时页面会在 1 点视口里布局）。
   这条由 `webviewProbe.test.tsx` 在无头引擎里钉死：同样的父容器，不写 style 的 WebView
   `onLayout` 得到高度 0，写了 `width/height` 的得到 300 —— 不必上真机就能复现与验证。
6. `View` / `WebView` 的 `onLayout` 回调给的是真实帧尺寸，诊断时优先上报它，比猜 `windowSize()` 可靠。
7. `Updater.aboutInfo()` 在 Android 运行时里不存在（返回 `{}`），版本号要编译进 bundle（`src/buildInfo.ts`）。

## CHH 登录现状
验证是**腾讯 TCaptcha 滑动拼图**（`turing.captcha.qcloud.com`，appid 2042934220），不是极验 GT4。
exp.15 的 TLS 补丁已让登录页真正加载（真机日志：`title=登录 - Chiphell`、`dom=24858`、原生 fetch `HTTP 200`）。
exp.16 只做收尾打磨：页面就绪后标题栏提示改成操作指引，检测到 `action=logout`/会员头时「已完成登录」按钮转绿，
告诉读者会话已经生效再离开登录层。

## exp.17：登录页被反复重载（滑块/表单被不断重置）
真机日志里页面明明已 `dom=24858`，却每隔 0.6–0.9 秒又出现 `[nav] load(login)`。三处都已修：
1. `WebBridgeHost` 的导航 effect 只在 `webLoginOpen()` **真的变化**时执行（`lastOpen` 放模块作用域）。
   该 effect 里 `navigateSiteView` 的 900ms 重试回调会读 `siteViewPageSeen()`，订阅泄漏后页面一提交
   （`pageSeen=true`）就会把 effect 再触发一次 → 再导航 → 再提交，形成自激循环。
2. `navigateSiteView(which, force)` 增加幂等判断：地址相同且页面已绘制时不再重载；只有登录层的
   「登录表单」「刷新」「重新加载」传 `force=true`。
3. 冷启动那一次 900ms 重试改为「本次导航从未提交到文档」才执行（`navSeq`/`committedSeq`），
   避免把刚画出来的移动版登录页再刷一遍（日志里 16.336 / 17.049 两次 loadStart 就是它）。

教训：nsh 的 effect 若在回调/定时器里读 signal，可能被订阅，必须在入口用状态比较（模块级变量）挡掉重复执行。

## exp.19：让日志自证版本 + 桌面版/手机版切换
exp.18 的日志回传里没有 `from=` 也没有 `[page] forms=`，与 exp.18 的代码不符 → 手机上跑的是 exp.17
（Android 侧可能残留旧包 `com.discuss.discoveryosx`，或安装未覆盖）。为避免再次对着旧日志排查：
1. `WebBridgeHost` 启动首行写 `[app] running=<版本> build=<号> source=<embedded|package> package=<版本>/<号>`，
   以后任何诊断日志第一行就能确认装的是哪一版。
2. 登录层头部把「登录表单」按钮换成「桌面版/手机版」切换：`loginTemplate` signal 决定导航到
   `mobile=no` 还是 `mobile=2`，切换即强制重载。移动版模板在 WebView 里若渲染塌陷，可一键换桌面版。
3. 状态行会带当前模板名（“页面已就绪（手机版/桌面版）”）。

## exp.21：白屏的真因——WebView 自己没有高度
exp.20 加了 `onLayout` 上报后，真机日志一眼看到病根：
`[view] frame 360x718 at 0,82` 而 `[view] webview 360x0 at 0,0` —— 外层容器尺寸完全正确，
**里面的 WebView 高度是 0**。页面于是拿到 `viewport=360x0 / doc=360x0 / bodyH=0`，
`forms=2 inputs=14 cap=true` 都齐全，但没有任何像素可画。

1. 给 `<WebView>` 加 `style={{ width, height }}`，与外层 frame 同值；子节点没有高度就是 0 高，
   父容器有尺寸不会自动让子节点撑满。
2. 帧保持常量（`top: 82`，宽高由 `windowSize()` 派生），隐藏只切 `opacity`，不再用 1×1。
3. `[app] running=?` 是因为 `Updater.aboutInfo()` 在该运行时不存在（返回 `{}`）；新增
   `src/buildInfo.ts` 把版本写进 bundle，日志首行变成
   `[app] running=1.2.2-dual-exp.21-size build=140`，关于页也用它兜底。

## exp.20：把 WebView 的帧固定下来（记录，真因见 exp.21）
exp.19 的探针给出 `[page] forms=2 inputs=14 frames=0 cap=true formShown=true bodyH=0`：
元素齐全、滑块容器在，可视高度是 0。exp.20 先把帧从“1×1 ↔ 整屏”改成常量、隐藏改 `opacity`，
并给容器与 WebView 都加 `onLayout` 上报、探针补 `viewport/doc/formTop/formH`，看门狗改为重载前
先读真实文档（`syncPageSeenFromView()`）。日志随即证明：帧一直是对的，是 WebView 自己没有高度。

## exp.18：给导航加来源标签与页面探针
exp.17 之后真机日志里仍每 0.6 s 一次 `[nav] load(login)`，且**一次 `skip` 都没有** → 说明走的是
`force=true` 路径（只有登录层按钮会这么传）。为不再靠猜：
1. `navigateSiteView(which, force, from)` 增加 `from` 标签，日志变成
   `load(login) … from=sheet-open|sheet-close|btn:form|btn:refresh|btn:reload|watchdog`；
   另加 1.5 s 同址限流，任何来源都不可能每 0.6 s 刷一次。
2. `page` 消息扩展为页面内容探针：`forms / inputs / frames / cap / formShown / bodyH / head`，
   并单列一行 `[page] forms=… inputs=… frames=… cap=… formShown=… bodyH=… head="…"`。
   `head` 是可见文本前 60 字——用于判断“DOM 24 KB 但读者看到白屏”到底是不是视觉空白。

复测顺序：覆盖安装 → 打开 CHH → 「在 App 内登录」→ 等页面稳定（不要连点刷新）→ 拖滑块 + 账号密码 + 站点「登录」
→ 右上按钮变绿后点它 → 回 App 看双站身份区是否出现 Chiphell 账号。
