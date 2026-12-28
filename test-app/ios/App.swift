// Test only: Play4Perks in an app, with Golden Dragon and the lounge chat floating on top of it.
// The game is opened as itself, not inside our page, so its sign-in is not blocked, and what a
// player types there goes straight to Golden Dragon: this app never reads it.
import UIKit
import WebKit

let site = Bundle.main.object(forInfoDictionaryKey: "P4PSite") as! String
let gameHost = "playgd.mobi"
let gold = UIColor(red: 0.96, green: 0.77, blue: 0.26, alpha: 1)
let night = UIColor(red: 0.05, green: 0.02, blue: 0.09, alpha: 1)

@main
final class AppDelegate: UIResponder, UIApplicationDelegate {}

final class SceneDelegate: UIResponder, UIWindowSceneDelegate {
  var window: UIWindow?
  func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options: UIScene.ConnectionOptions) {
    guard let scene = scene as? UIWindowScene else { return }
    window = UIWindow(windowScene: scene)
    window?.rootViewController = SiteController()
    window?.makeKeyAndVisible()
  }
}

func makeWeb(_ scripts: [String] = [], handler: WKScriptMessageHandler? = nil) -> WKWebView {
  let c = WKWebViewConfiguration()
  c.allowsInlineMediaPlayback = true
  c.mediaTypesRequiringUserActionForPlayback = []
  // On the local copy only: signed in as the made-up test player.
  if site.hasPrefix("http://localhost") {
    c.userContentController.addUserScript(WKUserScript(source: """
      window.__e = []; addEventListener('error', (e) => __e.push(String(e.message || e.target?.src)), true); addEventListener('unhandledrejection', (e) => __e.push(String(e.reason)))
      if (location.hostname === 'localhost' && !localStorage.getItem('p4p_customer_token')) {
        const x = new XMLHttpRequest(); x.open('GET', '/zz-local-tok-rosa.txt', false); x.send()
        localStorage.setItem('p4p_customer_token', x.responseText.trim()); localStorage.setItem('p4p_user_role', 'customer')
      }
      """, injectionTime: .atDocumentStart, forMainFrameOnly: true))
  }
  for s in scripts { c.userContentController.addUserScript(WKUserScript(source: s, injectionTime: .atDocumentEnd, forMainFrameOnly: true)) }
  if let handler { c.userContentController.add(handler, name: "chat") }
  let w = WKWebView(frame: .zero, configuration: c)
  w.isOpaque = false
  w.backgroundColor = night
  w.scrollView.contentInsetAdjustmentBehavior = .never
  return w
}

// The website. Only the Play button of the game is taken over by the app.
final class SiteController: UIViewController, WKUIDelegate, WKNavigationDelegate {
  let web = makeWeb()
  override var supportedInterfaceOrientations: UIInterfaceOrientationMask { .portrait }
  override func viewDidLoad() {
    view.backgroundColor = night
    web.uiDelegate = self
    web.navigationDelegate = self
    web.translatesAutoresizingMaskIntoConstraints = false
    view.addSubview(web)
    NSLayoutConstraint.activate([
      web.topAnchor.constraint(equalTo: view.safeAreaLayoutGuide.topAnchor), web.bottomAnchor.constraint(equalTo: view.bottomAnchor),
      web.leadingAnchor.constraint(equalTo: view.leadingAnchor), web.trailingAnchor.constraint(equalTo: view.trailingAnchor)])
    web.load(URLRequest(url: URL(string: site + "/customer/games/golden-dragon")!))
  }
  func webView(_ w: WKWebView, didFailProvisionalNavigation n: WKNavigation!, withError e: Error) { print("site failed:", e.localizedDescription) }
  func webView(_ w: WKWebView, didFinish n: WKNavigation!) {
    print("site loaded:", w.url?.absoluteString ?? "-")
    #if DEBUG
    DispatchQueue.main.asyncAfter(deadline: .now() + 4) { w.evaluateJavaScript("JSON.stringify({p:location.pathname,e:window.__e,t:document.body.innerText.slice(0,150),h:innerHeight})") { r, e in print("page:", r ?? e ?? "") } }
    #endif
  }
  override var preferredStatusBarStyle: UIStatusBarStyle { .lightContent }
  func webView(_ w: WKWebView, createWebViewWith c: WKWebViewConfiguration, for a: WKNavigationAction, windowFeatures f: WKWindowFeatures) -> WKWebView? {
    guard let url = a.request.url else { return nil }
    if url.host == gameHost {
      let game = GameController(url: url)
      game.modalPresentationStyle = .fullScreen
      present(game, animated: true)
    } else { UIApplication.shared.open(url) }
    return nil
  }
}

final class GameController: UIViewController, WKScriptMessageHandler, UITextFieldDelegate {
  let url: URL
  let game = makeWeb()
  lazy var chat = makeWeb([Self.chatOnly], handler: self)
  let bubble = UIButton(type: .custom), badge = UILabel(), preview = UILabel(), panel = UIView()
  let leave = UIButton(type: .custom), field = UITextField(), send = UIButton(type: .custom)
  var unread = 0, open = false, keyboard: CGFloat = 0, spot = CGPoint(x: 1, y: 0.42), hidePreview: Timer?

  init(url: URL) { self.url = url; super.init(nibName: nil, bundle: nil) }
  required init?(coder: NSCoder) { fatalError() }
  override var supportedInterfaceOrientations: UIInterfaceOrientationMask { .landscape }
  override var preferredInterfaceOrientationForPresentation: UIInterfaceOrientation { .landscapeRight }
  override var prefersStatusBarHidden: Bool { true }
  override var prefersHomeIndicatorAutoHidden: Bool { true }

  // Our own lounge page, with only its chat left, and a note to the app for each new message.
  static let chatOnly = """
  (() => {
    const css = document.createElement('style')
    css.textContent = `.game-play-bar,.game-play-start,.lounge-nick,.game-lounge-rules{display:none!important}
      .game-play-page .game-play-body{display:block!important}
      .game-play-page .game-play-lounge{position:absolute!important;inset:0!important;height:auto!important;visibility:visible!important;transform:none!important}
      .game-play-page .game-lounge{border:0!important;border-radius:0!important;padding:0!important}
      .game-play-page .game-lounge-head{padding:8px 52px 8px 12px!important}
      .game-play-page .game-lounge-messages{padding:8px 10px!important;gap:8px!important}
      .game-play-page .game-lounge-compose form{display:none!important}
      .game-play-page .game-lounge-compose{padding:0!important}
      .p4p-typing .game-lounge-head{display:none!important}
      .p4p-typing .game-play-lounge .game-lounge-messages{padding-right:48px!important}`
    document.head.append(css)
    // The app has its own typing line, so the keyboard never covers it. It sends through the page's own box.
    window.p4pSend = (text) => {
      const box = document.querySelector('.game-lounge-compose input')
      if (!box) return false
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(box, text)
      box.dispatchEvent(new Event('input', { bubbles: true }))
      setTimeout(() => box.form.requestSubmit(), 60)
      return true
    }
    window.p4pTyping = (on) => {
      document.documentElement.classList.toggle('p4p-typing', on)
      const list = document.querySelector('.game-lounge-messages')
      for (const ms of [50, 300, 700]) setTimeout(() => { if (list) list.scrollTop = list.scrollHeight }, ms)
    }
    let seen = null
    const look = () => {
      const all = [...document.querySelectorAll('.game-lounge-msg')]
      if (!all.length) return
      const fresh = seen ? all.filter((m) => !seen.has(m) && !m.classList.contains('is-own')) : []
      const first = !seen
      seen = new Set(all)
      if (first || !fresh.length) return
      const last = fresh.at(-1)
      const who = last.querySelector('.game-lounge-who')?.firstChild?.textContent || ''
      webkit.messageHandlers.chat.postMessage({ count: fresh.length, who, text: last.querySelector('.game-lounge-bubble')?.lastChild?.textContent || '' })
    }
    new MutationObserver(look).observe(document.body, { childList: true, subtree: true })
  })()
  """

  override func viewDidLoad() {
    view.backgroundColor = .black
    view.addSubview(game)
    game.load(URLRequest(url: url))

    panel.backgroundColor = night
    panel.layer.cornerRadius = 16; panel.layer.borderWidth = 1.5; panel.layer.borderColor = gold.cgColor; panel.clipsToBounds = true
    panel.alpha = 0; panel.isUserInteractionEnabled = false
    view.addSubview(panel)
    panel.addSubview(chat)
    chat.scrollView.isScrollEnabled = false
    chat.load(URLRequest(url: URL(string: site + "/customer/games/golden-dragon")!))
    let close = UIButton(type: .custom)
    close.setImage(UIImage(systemName: "xmark"), for: .normal); close.tintColor = .white; close.accessibilityLabel = "Close chat"
    close.backgroundColor = UIColor(white: 1, alpha: 0.14); close.layer.cornerRadius = 17; close.tag = 7
    close.addTarget(self, action: #selector(toggle), for: .touchUpInside)
    panel.addSubview(close)

    field.attributedPlaceholder = NSAttributedString(string: "Say something...", attributes: [.foregroundColor: UIColor(white: 1, alpha: 0.5)])
    field.textColor = .white; field.tintColor = gold; field.font = .systemFont(ofSize: 16); field.returnKeyType = .send
    field.backgroundColor = UIColor(red: 0.14, green: 0.06, blue: 0.24, alpha: 1); field.layer.cornerRadius = 19
    field.layer.borderWidth = 1; field.layer.borderColor = gold.withAlphaComponent(0.7).cgColor
    field.leftView = UIView(frame: CGRect(x: 0, y: 0, width: 14, height: 1)); field.leftViewMode = .always
    field.accessibilityLabel = "Message the other players"; field.keyboardAppearance = .dark; field.delegate = self
    panel.addSubview(field)
    send.setImage(UIImage(systemName: "paperplane.fill"), for: .normal); send.tintColor = night; send.backgroundColor = gold
    send.layer.cornerRadius = 19; send.accessibilityLabel = "Send"
    send.addTarget(self, action: #selector(sendNow), for: .touchUpInside)
    panel.addSubview(send)

    preview.backgroundColor = night.withAlphaComponent(0.92); preview.textColor = .white; preview.font = .systemFont(ofSize: 13, weight: .medium)
    preview.layer.cornerRadius = 12; preview.layer.borderWidth = 1; preview.layer.borderColor = gold.withAlphaComponent(0.7).cgColor
    preview.clipsToBounds = true; preview.textAlignment = .center; preview.alpha = 0
    view.addSubview(preview)

    bubble.backgroundColor = UIColor(red: 0.62, green: 0.06, blue: 0.85, alpha: 1)
    bubble.setImage(UIImage(systemName: "bubble.left.and.bubble.right.fill"), for: .normal); bubble.tintColor = .white
    bubble.layer.cornerRadius = 25; bubble.layer.borderWidth = 2; bubble.layer.borderColor = gold.cgColor
    bubble.accessibilityLabel = "Open chat"
    bubble.addTarget(self, action: #selector(toggle), for: .touchUpInside)
    bubble.addGestureRecognizer(UIPanGestureRecognizer(target: self, action: #selector(drag)))
    view.addSubview(bubble)
    badge.backgroundColor = .systemRed; badge.textColor = .white; badge.font = .systemFont(ofSize: 12, weight: .bold); badge.textAlignment = .center
    badge.layer.cornerRadius = 10; badge.clipsToBounds = true; badge.isHidden = true; badge.isUserInteractionEnabled = false
    view.addSubview(badge)

    leave.setImage(UIImage(systemName: "chevron.left"), for: .normal); leave.tintColor = .white; leave.accessibilityLabel = "Back to Play4Perks"
    leave.backgroundColor = UIColor(white: 0, alpha: 0.45); leave.layer.cornerRadius = 17
    leave.addTarget(self, action: #selector(back), for: .touchUpInside)
    view.addSubview(leave)
    NotificationCenter.default.addObserver(self, selector: #selector(keys), name: UIResponder.keyboardWillChangeFrameNotification, object: nil)
  }

  override func viewDidLayoutSubviews() { place() }

  func place() {
    let b = view.bounds, s = view.safeAreaInsets
    game.frame = b.inset(by: UIEdgeInsets(top: 0, left: s.left, bottom: 0, right: s.right))
    let area = b.inset(by: UIEdgeInsets(top: 8, left: max(8, s.left), bottom: max(8, s.bottom), right: max(8, s.right)))
    leave.frame = CGRect(x: max(8, s.left - 42), y: 10, width: 34, height: 34)
    bubble.frame = CGRect(x: area.minX + (area.width - 50) * spot.x, y: area.minY + (area.height - 50) * spot.y, width: 50, height: 50)
    let n = badge.intrinsicContentSize.width + 11
    badge.frame = CGRect(x: bubble.frame.maxX - 14, y: bubble.frame.minY - 5, width: max(20, n), height: 20)
    let w = min(area.width, keyboard > 0 ? 440 : 330), bottom = min(area.maxY, b.height - keyboard - 4)
    let right = spot.x > 0.5
    panel.frame = CGRect(x: right ? area.maxX - w : area.minX, y: area.minY, width: w, height: max(90, bottom - area.minY))
    let h = panel.bounds.height
    chat.frame = CGRect(x: 0, y: 0, width: w, height: h - 50)
    field.frame = CGRect(x: 8, y: h - 45, width: w - 62, height: 38)
    send.frame = CGRect(x: w - 46, y: h - 45, width: 38, height: 38)
    panel.viewWithTag(7)?.frame = CGRect(x: w - 42, y: 6, width: 34, height: 34)
    let pw = min(260, preview.intrinsicContentSize.width + 24)
    preview.frame = CGRect(x: right ? bubble.frame.minX - pw - 8 : bubble.frame.maxX + 8, y: bubble.frame.midY - 16, width: pw, height: 32)
  }

  @objc func toggle() {
    open.toggle()
    if open { unread = 0; badge.isHidden = true; preview.alpha = 0 } else { view.endEditing(true) }
    panel.isUserInteractionEnabled = open
    UIView.animate(withDuration: 0.2) { self.panel.alpha = self.open ? 1 : 0; self.bubble.alpha = self.open ? 0 : 1; self.place() }
  }

  @objc func drag(_ g: UIPanGestureRecognizer) {
    let t = g.translation(in: view); g.setTranslation(.zero, in: view)
    let w = view.bounds.width - view.safeAreaInsets.left - view.safeAreaInsets.right - 50, h = view.bounds.height - view.safeAreaInsets.bottom - 66
    spot = CGPoint(x: min(1, max(0, spot.x + t.x / w)), y: min(1, max(0, spot.y + t.y / h)))
    if g.state == .ended { spot.x = spot.x > 0.5 ? 1 : 0; UIView.animate(withDuration: 0.2) { self.place() } } else { place() }
  }

  @objc func keys(_ n: Notification) {
    guard let f = n.userInfo?[UIResponder.keyboardFrameEndUserInfoKey] as? CGRect else { return }
    // Only when the chat is being typed in: the game looks after itself.
    keyboard = open ? max(0, view.bounds.height - view.convert(f, from: nil).minY) : 0
    chat.evaluateJavaScript("p4pTyping(\(keyboard > 0))")
    UIView.animate(withDuration: 0.25) { self.place() }
  }

  func textFieldShouldReturn(_ f: UITextField) -> Bool { sendNow(); return false }
  func textField(_ f: UITextField, shouldChangeCharactersIn r: NSRange, replacementString t: String) -> Bool {
    ((f.text ?? "") as NSString).replacingCharacters(in: r, with: t).utf16.count <= 300
  }

  @objc func sendNow() {
    let text = (field.text ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
    guard !text.isEmpty else { return }
    chat.callAsyncJavaScript("return p4pSend(text)", arguments: ["text": text], in: nil, in: .page) { r in
      if case .success(let ok) = r, ok as? Bool == true { self.field.text = "" }
    }
  }

  @objc func back() {
    let a = UIAlertController(title: "Leave the game?", message: nil, preferredStyle: .alert)
    a.addAction(UIAlertAction(title: "Stay", style: .cancel))
    a.addAction(UIAlertAction(title: "Leave", style: .destructive) { _ in
      self.chat.configuration.userContentController.removeAllScriptMessageHandlers()
      self.dismiss(animated: true)
    })
    present(a, animated: true)
  }

  func userContentController(_ c: WKUserContentController, didReceive m: WKScriptMessage) {
    guard !open, let d = m.body as? [String: Any], let count = d["count"] as? Int else { return }
    unread += count
    badge.text = unread > 99 ? "99+" : "\(unread)"; badge.isHidden = false
    preview.text = "\(d["who"] as? String ?? ""): \(d["text"] as? String ?? "")"
    place(); preview.alpha = 1
    hidePreview?.invalidate()
    hidePreview = .scheduledTimer(withTimeInterval: 5, repeats: false) { _ in UIView.animate(withDuration: 0.3) { self.preview.alpha = 0 } }
  }
}
