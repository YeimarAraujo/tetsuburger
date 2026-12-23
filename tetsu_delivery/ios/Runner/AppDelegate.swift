import Flutter
import UIKit
import UserNotifications
import AudioToolbox

private final class LocalAlerts: NSObject, UNUserNotificationCenterDelegate {
  func userNotificationCenter(_ center: UNUserNotificationCenter,
    willPresent notification: UNNotification,
    withCompletionHandler completionHandler: @escaping (UNNotificationPresentationOptions) -> Void) {
    completionHandler(notification.request.identifier.hasPrefix("tetsu-local-") ? [.banner, .sound] : [])
  }

  func handle(_ call: FlutterMethodCall, result: @escaping FlutterResult) {
    let center = UNUserNotificationCenter.current()
    switch call.method {
    case "notifications":
      func read() {
        center.getNotificationSettings { settings in
          DispatchQueue.main.async {
            switch settings.authorizationStatus {
            case .authorized, .provisional, .ephemeral: result("granted")
            case .denied: result("denied")
            default: result("pending")
            }
          }
        }
      }
      if call.arguments as? Bool == true {
        center.requestAuthorization(options: [.alert, .sound]) { _, _ in read() }
      } else { read() }
    case "ring":
      AudioServicesPlaySystemSound(1007)
      result(nil)
    case "local":
      guard let args = call.arguments as? [String: Any], let key = args["id"] as? String else {
        result(FlutterError(code: "INVALID", message: "Falta el evento", details: nil))
        return
      }
      let content = UNMutableNotificationContent()
      content.title = args["lab"] as? Bool == true ? "PRUEBA · Tetsu Delivery" : "Tetsu Delivery"
      content.body = args["offer"] as? Bool == true ? "Nuevo pedido disponible" : "Tienes una nueva asignación"
      content.sound = .default
      let request = UNNotificationRequest(identifier: "tetsu-local-" + key, content: content, trigger: nil)
      center.add(request) { error in DispatchQueue.main.async { result(error == nil) } }
    default: result(FlutterMethodNotImplemented)
    }
  }
}

@main
@objc class AppDelegate: FlutterAppDelegate, FlutterImplicitEngineDelegate {
  private let alerts = LocalAlerts()
  override func application(
    _ application: UIApplication,
    didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]?
  ) -> Bool {
    UNUserNotificationCenter.current().delegate = alerts
    return super.application(application, didFinishLaunchingWithOptions: launchOptions)
  }

  func didInitializeImplicitFlutterEngine(_ engineBridge: FlutterImplicitEngineBridge) {
    GeneratedPluginRegistrant.register(with: engineBridge.pluginRegistry)
    if let registrar = engineBridge.pluginRegistry.registrar(forPlugin: "TetsuLocalAlerts") {
      let channel = FlutterMethodChannel(name: "tetsu/alert", binaryMessenger: registrar.messenger())
      channel.setMethodCallHandler(alerts.handle)
    }
  }
}
