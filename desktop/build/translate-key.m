#import <Foundation/Foundation.h>
#import <Security/Security.h>

// Only a fixed service/account. Never pass credentials through command arguments.
int main(int argc,const char *argv[]) {
  @autoreleasepool {
    if (argc!=2) return 1;
    NSString *op=[NSString stringWithUTF8String:argv[1]];
    NSMutableDictionary *q=[@{(__bridge id)kSecClass:(__bridge id)kSecClassGenericPassword,
      (__bridge id)kSecAttrAccount:@"translation",
      (__bridge id)kSecAttrService:@"com.cookie.kadaidashboard.sarashina"} mutableCopy];
    OSStatus rc=errSecParam;
    if ([op isEqualToString:@"save"]) {
      NSData *input=[[NSFileHandle fileHandleWithStandardInput] readDataToEndOfFile];
      if (!input.length || input.length>4096) return 1;
      NSDictionary *fields=@{(__bridge id)kSecValueData:input};
      rc=SecItemUpdate((__bridge CFDictionaryRef)q,(__bridge CFDictionaryRef)fields);
      if (rc==errSecItemNotFound) {
        [q addEntriesFromDictionary:fields];
        rc=SecItemAdd((__bridge CFDictionaryRef)q,NULL);
      }
    } else if ([op isEqualToString:@"remove"]) {
      rc=SecItemDelete((__bridge CFDictionaryRef)q);
    } else if ([op isEqualToString:@"get"] || [op isEqualToString:@"status"]) {
      BOOL read=[op isEqualToString:@"get"];
      q[read?(__bridge id)kSecReturnData:(__bridge id)kSecReturnAttributes]=@YES;
      CFTypeRef result=NULL;
      rc=SecItemCopyMatching((__bridge CFDictionaryRef)q,&result);
      if (rc==errSecSuccess && read && result)
        [[NSFileHandle fileHandleWithStandardOutput] writeData:(__bridge NSData *)result];
      if (result) CFRelease(result);
    }
    return rc==errSecSuccess?0:(rc==errSecItemNotFound?2:1);
  }
}
