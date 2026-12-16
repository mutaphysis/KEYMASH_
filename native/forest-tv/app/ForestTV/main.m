// MYCELIUM_ on the Apple TV: a view backed by a CAMetalLayer, handed to the Rust forest (forest-tv), which draws on
// every display frame and plays the forest's sound. The Siri Remote: swipe on its touch surface to move the camera
// (it follows the thumb and coasts on when it lets go; the camera is yours until the forest moves on), click to move
// on at once, up and down on the ring to zoom, play/pause to mute.
// The text whose forest grows: `-text "…"` as a launch argument (NSUserDefaults), else the clock's: the time of day
// and the season outside (christmas from the 24th to the 26th of December), the new words' forest coming next as the
// hour crosses into another part of the day. The piano is the
// Salamander Grand Piano (CC BY 3.0): its credit shows at launch, and stays in the bundle (piano/CREDITS.md).
#import <AVFAudio/AVFAudio.h>
#import <QuartzCore/QuartzCore.h>
#import <UIKit/UIKit.h>

extern int forest_start(void *layer, unsigned w, unsigned h, double scale, double after, const char *resources, const char *text,
                        unsigned hour, unsigned month, unsigned day);
extern void forest_clock(unsigned hour, unsigned month, unsigned day);
extern void forest_frame(double t);
extern void forest_resize(unsigned w, unsigned h);
extern void forest_pan(double dx, double dy);
extern void forest_hold(int on);
extern void forest_zoom(double f);
extern void forest_move_on(void);
extern int forest_toggle_mute(void);
extern void forest_away(void);

/// how far a swipe moves the camera: the remote's surface is small, the forest wide
static const double PAN_GAIN = 1.6;

@interface MetalView : UIView
@end
@implementation MetalView
+ (Class)layerClass { return CAMetalLayer.class; }
@end

@interface ForestController : UIViewController
@property(nonatomic) CADisplayLink *link;
@property(nonatomic) NSTimer *clock;
@property(nonatomic) CGPoint swiped;
@property(nonatomic) BOOL running;
@end

@implementation ForestController
- (void)loadView { self.view = [[MetalView alloc] initWithFrame:UIScreen.mainScreen.bounds]; }

/// the local time now, as the forest's clock text reads it
static NSDateComponents *now(void) {
  return [NSCalendar.currentCalendar components:NSCalendarUnitHour | NSCalendarUnitMonth | NSCalendarUnitDay fromDate:NSDate.date];
}
- (void)tock {
  NSDateComponents *c = now();
  forest_clock((unsigned)c.hour, (unsigned)c.month, (unsigned)c.day);
}

- (void)viewDidAppear:(BOOL)animated {
  [super viewDidAppear:animated];
  if (self.running) return;
  // a pixel per point: 1080p, which tvOS scales up onto a 4K screen. The scene is drawn smaller than the screen
  // anyway (the A12's pixel budget, 600k), and post's smooth stretch of it (B-spline) at 4K cost a rung of that budget;
  // at 1080p it reads a quarter of the pixels
  CGFloat scale = 1;
  self.view.contentScaleFactor = scale;
  CGSize size = self.view.bounds.size;
  unsigned w = (unsigned)(size.width * scale), h = (unsigned)(size.height * scale);
  CAMetalLayer *layer = (CAMetalLayer *)self.view.layer;
  layer.drawableSize = CGSizeMake(w, h);
  NSString *text = [NSUserDefaults.standardUserDefaults stringForKey:@"text"];
  NSDateComponents *c = now();
  if (!forest_start((__bridge void *)layer, w, h, scale, UIScreen.mainScreen.nativeScale / scale, NSBundle.mainBundle.resourcePath.UTF8String, text.UTF8String,
                    (unsigned)c.hour, (unsigned)c.month, (unsigned)c.day))
    return;
  self.running = YES;
  // the clock's text changes at most on the hour: a look every minute is soon enough
  self.clock = [NSTimer scheduledTimerWithTimeInterval:60 target:self selector:@selector(tock) userInfo:nil repeats:YES];
  self.link = [CADisplayLink displayLinkWithTarget:self selector:@selector(tick)];
  [self.link addToRunLoop:NSRunLoop.mainRunLoop forMode:NSRunLoopCommonModes];
  UIPanGestureRecognizer *pan = [[UIPanGestureRecognizer alloc] initWithTarget:self action:@selector(swipe:)];
  pan.allowedTouchTypes = @[ @(UITouchTypeIndirect) ];
  [self.view addGestureRecognizer:pan];
  [self credit];
  [NSNotificationCenter.defaultCenter addObserver:self selector:@selector(away) name:UIApplicationDidEnterBackgroundNotification object:nil];
  [NSNotificationCenter.defaultCenter addObserver:self selector:@selector(back) name:UIApplicationWillEnterForegroundNotification object:nil];
}

- (void)tick { forest_frame(CACurrentMediaTime()); }

- (void)away {
  self.link.paused = YES;
  forest_away();
}
- (void)back {
  self.link.paused = NO;
  [self tock];
}

/// the remote's touch surface: the camera follows the thumb, the world moving the other way (a touch screen drags the
/// world; on the remote the thumb steers where to look)
- (void)swipe:(UIPanGestureRecognizer *)g {
  CGPoint p = [g translationInView:self.view];
  if (g.state == UIGestureRecognizerStateBegan) {
    self.swiped = CGPointZero;
    forest_hold(1);
  }
  CGFloat k = -self.view.contentScaleFactor * PAN_GAIN;
  forest_pan((p.x - self.swiped.x) * k, (p.y - self.swiped.y) * k);
  self.swiped = p;
  if (g.state == UIGestureRecognizerStateEnded || g.state == UIGestureRecognizerStateCancelled || g.state == UIGestureRecognizerStateFailed) forest_hold(0);
}

- (void)pressesBegan:(NSSet<UIPress *> *)presses withEvent:(UIPressesEvent *)event {
  BOOL handled = NO;
  for (UIPress *p in presses) {
    switch (p.type) {
      case UIPressTypeSelect: forest_move_on(); handled = YES; break;
      case UIPressTypePlayPause: forest_toggle_mute(); handled = YES; break;
      case UIPressTypeUpArrow: forest_zoom(1.25); handled = YES; break;
      case UIPressTypeDownArrow: forest_zoom(0.8); handled = YES; break;
      default: break;
    }
  }
  // Menu (and the rest) as tvOS has them: Menu leaves the app
  if (!handled) [super pressesBegan:presses withEvent:event];
}

/// the piano's licence asks for its credit: shown at launch, then faded
- (void)credit {
  UILabel *l = [UILabel new];
  l.text = @"Piano: Salamander Grand Piano V3 by Alexander Holm, CC BY 3.0";
  l.font = [UIFont systemFontOfSize:22];
  l.textColor = [UIColor colorWithWhite:1 alpha:0.7];
  l.translatesAutoresizingMaskIntoConstraints = NO;
  [self.view addSubview:l];
  [NSLayoutConstraint activateConstraints:@[
    [l.centerXAnchor constraintEqualToAnchor:self.view.centerXAnchor],
    [l.bottomAnchor constraintEqualToAnchor:self.view.bottomAnchor constant:-48],
  ]];
  [UIView animateWithDuration:2 delay:10 options:0 animations:^{ l.alpha = 0; } completion:^(BOOL done) { [l removeFromSuperview]; }];
}
@end

@interface AppDelegate : UIResponder <UIApplicationDelegate>
@end
@interface SceneDelegate : UIResponder <UIWindowSceneDelegate>
@property(strong, nonatomic) UIWindow *window;
@end

// tvOS 27 SDK apps must adopt the scene lifecycle: UIKit kills one that sets up its window in the app delegate.
@implementation SceneDelegate
- (void)scene:(UIScene *)scene willConnectToSession:(UISceneSession *)session options:(UISceneConnectionOptions *)options {
  self.window = [[UIWindow alloc] initWithWindowScene:(UIWindowScene *)scene];
  self.window.rootViewController = [ForestController new];
  [self.window makeKeyAndVisible];
}
@end

@implementation AppDelegate
- (UISceneConfiguration *)application:(UIApplication *)app configurationForConnectingSceneSession:(UISceneSession *)session options:(UISceneConnectionOptions *)options {
  UISceneConfiguration *c = [[UISceneConfiguration alloc] initWithName:@"Default" sessionRole:session.role];
  c.delegateClass = SceneDelegate.class;
  return c;
}
- (BOOL)application:(UIApplication *)app didFinishLaunchingWithOptions:(NSDictionary *)opts {
  // the forest plays its sound as music does, and is watched, not used: no screen saver over it
  [AVAudioSession.sharedInstance setCategory:AVAudioSessionCategoryPlayback error:nil];
  [AVAudioSession.sharedInstance setActive:YES error:nil];
  app.idleTimerDisabled = YES;
  return YES;
}
@end

int main(int argc, char *argv[]) {
  @autoreleasepool {
    return UIApplicationMain(argc, argv, nil, NSStringFromClass(AppDelegate.class));
  }
}
