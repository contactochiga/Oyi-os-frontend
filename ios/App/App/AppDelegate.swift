import UIKit
import Capacitor
import UserNotifications
import WebKit

@UIApplicationMain
class AppDelegate: UIResponder, UIApplicationDelegate, UNUserNotificationCenterDelegate {

    var window: UIWindow?
    private var nativeVoice: NativeVoiceBridge?
    #if DEBUG && OYI_PRIVATE_NATIVE_VOICE_SANDBOX
    private var showedPrivateVoiceEnrollment = false
    #if OYI_PRIVATE_NATIVE_VOICE_ACCEPTANCE
    private var approvedVoiceCoordinator: AnyObject?
    #endif
    #endif

    func application(_ application: UIApplication, didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]?) -> Bool {
        UNUserNotificationCenter.current().delegate = self
        if let transport = NativeVoiceBridge.configuredTransport() {
            nativeVoice = NativeVoiceBridge(transport: transport)
        }
        #if DEBUG && OYI_PRIVATE_NATIVE_VOICE_SANDBOX && OYI_PRIVATE_NATIVE_VOICE_ACCEPTANCE
        if #available(iOS 14.0, *) {
            let coordinator = NativeVoiceApprovedCoordinator()
            approvedVoiceCoordinator = coordinator
            coordinator?.recoverIfPreviouslyEnrolled()
        }
        #endif
        return true
    }

    func applicationWillResignActive(_ application: UIApplication) {
        // Sent when the application is about to move from active to inactive state. This can occur for certain types of temporary interruptions (such as an incoming phone call or SMS message) or when the user quits the application and it begins the transition to the background state.
        // Use this method to pause ongoing tasks, disable timers, and invalidate graphics rendering callbacks. Games should use this method to pause the game.
    }

    func applicationDidEnterBackground(_ application: UIApplication) {
        // Use this method to release shared resources, save user data, invalidate timers, and store enough application state information to restore your application to its current state in case it is terminated later.
        // If your application supports background execution, this method is called instead of applicationWillTerminate: when the user quits.
    }

    func applicationWillEnterForeground(_ application: UIApplication) {
        // Called as part of the transition from the background to the active state; here you can undo many of the changes made on entering the background.
    }

    func applicationDidBecomeActive(_ application: UIApplication) {
        #if DEBUG && OYI_PRIVATE_NATIVE_VOICE_SANDBOX
        #if OYI_PRIVATE_NATIVE_VOICE_ACCEPTANCE
        if #available(iOS 14.0, *), let coordinator = approvedVoiceCoordinator as? NativeVoiceApprovedCoordinator,
           let view = (window?.rootViewController as? OyiBridgeViewController)?.bridge?.webView {
            coordinator.attachBundledWebView(view)
        }
        #endif
        // Not URL/deep-link/JS reachable. Only a developer launch argument may
        // open this native screen; no private backend or PushKit is started here.
        if ProcessInfo.processInfo.arguments.contains("-OyiNativeVoiceEnrollment"),
           !showedPrivateVoiceEnrollment, let root = window?.rootViewController,
           root.presentedViewController == nil {
            var configuration: NativeVoiceEnrollmentScreen.Configuration?
            #if OYI_PRIVATE_NATIVE_VOICE_ACCEPTANCE
            if #available(iOS 14.0, *), let coordinator = approvedVoiceCoordinator as? NativeVoiceApprovedCoordinator,
               let view = (root as? OyiBridgeViewController)?.bridge?.webView {
                coordinator.attachBundledWebView(view)
                configuration = coordinator.screenConfiguration
            }
            #endif
            showedPrivateVoiceEnrollment = true
            root.present(UINavigationController(rootViewController: NativeVoiceEnrollmentScreen(configuration: configuration)), animated: true)
        }
        #endif
        // Restart any tasks that were paused (or not yet started) while the application was inactive. If the application was previously in the background, optionally refresh the user interface.
    }

    func applicationWillTerminate(_ application: UIApplication) {
        // Called when the application is about to terminate. Save data if appropriate. See also applicationDidEnterBackground:.
    }

    func application(_ app: UIApplication, open url: URL, options: [UIApplication.OpenURLOptionsKey: Any] = [:]) -> Bool {
        // Called when the app was launched with a url. Feel free to add additional processing here,
        // but if you want the App API to support tracking app url opens, make sure to keep this call
        return ApplicationDelegateProxy.shared.application(app, open: url, options: options)
    }

    func application(_ application: UIApplication, continue userActivity: NSUserActivity, restorationHandler: @escaping ([UIUserActivityRestoring]?) -> Void) -> Bool {
        // Called when the app was launched with an activity, including Universal Links.
        // Feel free to add additional processing here, but if you want the App API to support
        // tracking app url opens, make sure to keep this call
        return ApplicationDelegateProxy.shared.application(application, continue: userActivity, restorationHandler: restorationHandler)
    }

    func application(_ application: UIApplication, didRegisterForRemoteNotificationsWithDeviceToken deviceToken: Data) {
        NotificationCenter.default.post(name: .capacitorDidRegisterForRemoteNotifications, object: deviceToken)
    }

    func application(_ application: UIApplication, didFailToRegisterForRemoteNotificationsWithError error: Error) {
        NotificationCenter.default.post(name: .capacitorDidFailToRegisterForRemoteNotifications, object: error)
    }

    func userNotificationCenter(_ center: UNUserNotificationCenter,
                                willPresent notification: UNNotification,
                                withCompletionHandler completionHandler: @escaping (UNNotificationPresentationOptions) -> Void) {
        if #available(iOS 14.0, *) {
            completionHandler([.banner, .badge, .sound])
        } else {
            completionHandler([.alert, .badge, .sound])
        }
    }

}
