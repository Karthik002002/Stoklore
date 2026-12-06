// Renders mobile/icon/launcher.svg (Android's adaptive icon, 108 x 108 canvas) into the iOS app icon:
// 1024 x 1024, the central 72 x 72 that Android shows, opaque (App Store icons may not have transparency).
//   xcrun swiftc -o /tmp/make_icon ios/make_icon.swift && /tmp/make_icon   (run from the repo root)
import AppKit
import UniformTypeIdentifiers

let svg = URL(fileURLWithPath: "mobile/icon/launcher.svg")
let out = URL(fileURLWithPath: "ios/Stoklore/Assets.xcassets/AppIcon.appiconset/icon-1024.png")
guard let img = NSImage(contentsOf: svg) else { print("cannot read \(svg.path) - run from the repo root"); exit(1) }
let side = 1024, full = CGFloat(side) * 108 / 72, inset = (full - CGFloat(side)) / 2
// RGB with the alpha byte ignored: the PNG comes out without transparency
guard let ctx = CGContext(data: nil, width: side, height: side, bitsPerComponent: 8, bytesPerRow: 0,
                          space: CGColorSpace(name: CGColorSpace.sRGB)!, bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue) else { exit(1) }
ctx.setFillColor(red: 0x0a / 255, green: 0x0c / 255, blue: 0x0f / 255, alpha: 1)
ctx.fill(CGRect(x: 0, y: 0, width: side, height: side))
NSGraphicsContext.saveGraphicsState()
NSGraphicsContext.current = NSGraphicsContext(cgContext: ctx, flipped: false)
img.draw(in: NSRect(x: -inset, y: -inset, width: full, height: full))
NSGraphicsContext.restoreGraphicsState()
guard let cg = ctx.makeImage(), let dest = CGImageDestinationCreateWithURL(out as CFURL, UTType.png.identifier as CFString, 1, nil) else { exit(1) }
CGImageDestinationAddImage(dest, cg, nil)
guard CGImageDestinationFinalize(dest) else { print("could not write \(out.path)"); exit(1) }
print("wrote \(out.path)")
