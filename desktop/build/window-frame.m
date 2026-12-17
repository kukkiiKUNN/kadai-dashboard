// Return geometry only. No window titles, pixels, input monitoring, or AX permission.
#import <AppKit/AppKit.h>
#import <CoreGraphics/CoreGraphics.h>
#import <unistd.h>

static BOOL frameFor(NSArray *windows, pid_t pid, CGRect *rect, unsigned *number, NSMutableArray *masks) {
    NSMutableArray<NSValue *> *above = [NSMutableArray array];
    unsigned found = 0;
    for (NSDictionary *w in windows) {
        if ([w[(id)kCGWindowLayer] intValue] != 0 || [w[(id)kCGWindowAlpha] doubleValue] <= 0.01) continue;
        CGRect r;
        if (!CGRectMakeWithDictionaryRepresentation((__bridge CFDictionaryRef)w[(id)kCGWindowBounds], &r)
            || CGRectIsEmpty(r)) continue;
        if ([w[(id)kCGWindowOwnerPID] intValue] != pid) {
            if (!found) [above addObject:[NSValue valueWithRect:r]];
            continue;
        }
        if (r.size.width < 100 || r.size.height < 70) continue;
        // A bundle ID alone cannot identify the target among multiple windows.
        if (++found > 1) return NO;
        *rect = r;
        *number = [w[(id)kCGWindowNumber] unsignedIntValue];
    }
    if (!found) return NO;

    for (NSValue *box in above) {
        CGRect mask = CGRectIntersection(*rect, box.rectValue);
        if (!CGRectIsEmpty(mask)) [masks addObject:[NSValue valueWithRect:mask]];
    }
    return YES;
}

int main(int argc, char **argv) {
    @autoreleasepool {
        if (argc != 2) return 1;
        NSString *bundle = [NSString stringWithUTF8String:argv[1]];
        const pid_t parent = getppid();
        // A short-lived, read-only helper. Relaunch on a subsequent operation if needed.
        for (int i=0; i<150 && getppid()==parent; i++) {
            @autoreleasepool {
                NSArray *apps = [NSRunningApplication runningApplicationsWithBundleIdentifier:bundle];
                CGRect r = CGRectZero;
                unsigned number = 0;
                NSMutableArray *masks = [NSMutableArray array];
                BOOL ok = NO;
                if (apps.count==1) {
                    NSRunningApplication *app = apps.firstObject;
                    NSArray *windows = CFBridgingRelease(CGWindowListCopyWindowInfo(
                        kCGWindowListOptionOnScreenOnly | kCGWindowListExcludeDesktopElements, kCGNullWindowID));
                    ok = frameFor(windows, app.processIdentifier, &r, &number, masks);
                }
                if (ok) {
                    printf("%.0f %.0f %.0f %.0f %u",r.origin.x,r.origin.y,r.size.width,r.size.height,number);
                    for (NSValue *box in masks) {
                        CGRect clip = box.rectValue;
                        printf(" %.0f %.0f %.0f %.0f",clip.origin.x,clip.origin.y,clip.size.width,clip.size.height);
                    }
                    puts("");
                }
                else puts("-");
                fflush(stdout);
            }
            usleep(160000);
        }
    }
    return 0;
}
