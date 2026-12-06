#!/usr/bin/env python3
"""Writes Stoklore.xcodeproj/project.pbxproj: one iPhone + iPad app target from Stoklore/*.swift, with the shared
web app (../mobile/assets, the same files Android ships) copied in as the "assets" folder. Re-run after adding a
Swift file:  python3 ios/make_project.py   (IDs are derived from names, so re-runs are stable)."""
import hashlib, os
os.chdir(os.path.dirname(os.path.abspath(__file__)))
def uid(s): return hashlib.md5(s.encode()).hexdigest()[:24].upper()
swift = sorted(f for f in os.listdir('Stoklore') if f.endswith('.swift'))
P, T, G, SG, PG = uid('project'), uid('target'), uid('main group'), uid('src group'), uid('products')
APP, SRC, RES, FW = uid('app product'), uid('sources'), uid('resources'), uid('frameworks')
CL_P, CL_T, DBG_P, REL_P, DBG_T, REL_T = uid('cl project'), uid('cl target'), uid('dbg p'), uid('rel p'), uid('dbg t'), uid('rel t')
ASSETS, ASSETS_B, PLIST = uid('assets ref'), uid('assets build'), uid('plist')
XCA, XCA_B = uid('xcassets ref'), uid('xcassets build') # the app icon (make_icon.swift)
files = {f: (uid('ref ' + f), uid('build ' + f)) for f in swift}
o = ['// !$*UTF8*$!\n{\n\tarchiveVersion = 1;\n\tclasses = {\n\t};\n\tobjectVersion = 56;\n\tobjects = {\n\n/* Begin PBXBuildFile section */\n']
for f, (r, b) in files.items(): o.append(f'\t\t{b} /* {f} in Sources */ = {{isa = PBXBuildFile; fileRef = {r} /* {f} */; }};\n')
o.append(f'\t\t{XCA_B} /* Assets.xcassets in Resources */ = {{isa = PBXBuildFile; fileRef = {XCA} /* Assets.xcassets */; }};\n')
o.append(f'\t\t{ASSETS_B} /* assets in Resources */ = {{isa = PBXBuildFile; fileRef = {ASSETS} /* assets */; }};\n/* End PBXBuildFile section */\n\n/* Begin PBXFileReference section */\n')
o.append(f'\t\t{APP} /* Stoklore.app */ = {{isa = PBXFileReference; explicitFileType = wrapper.application; includeInIndex = 0; path = Stoklore.app; sourceTree = BUILT_PRODUCTS_DIR; }};\n')
for f, (r, b) in files.items(): o.append(f'\t\t{r} /* {f} */ = {{isa = PBXFileReference; lastKnownFileType = sourcecode.swift; path = {f}; sourceTree = "<group>"; }};\n')
o.append(f'\t\t{XCA} /* Assets.xcassets */ = {{isa = PBXFileReference; lastKnownFileType = folder.assetcatalog; path = Assets.xcassets; sourceTree = "<group>"; }};\n')
o.append(f'\t\t{PLIST} /* Info.plist */ = {{isa = PBXFileReference; lastKnownFileType = text.plist.xml; path = Info.plist; sourceTree = "<group>"; }};\n')
o.append(f'\t\t{ASSETS} /* assets */ = {{isa = PBXFileReference; lastKnownFileType = folder; name = assets; path = ../mobile/assets; sourceTree = SOURCE_ROOT; }};\n/* End PBXFileReference section */\n\n')
o.append(f'/* Begin PBXFrameworksBuildPhase section */\n\t\t{FW} /* Frameworks */ = {{isa = PBXFrameworksBuildPhase; buildActionMask = 2147483647; files = (\n\t\t\t); runOnlyForDeploymentPostprocessing = 0; }};\n/* End PBXFrameworksBuildPhase section */\n\n/* Begin PBXGroup section */\n')
o.append(f'\t\t{G} = {{isa = PBXGroup; children = (\n\t\t\t\t{SG} /* Stoklore */,\n\t\t\t\t{ASSETS} /* assets */,\n\t\t\t\t{PG} /* Products */,\n\t\t\t); sourceTree = "<group>"; }};\n')
o.append(f'\t\t{SG} /* Stoklore */ = {{isa = PBXGroup; children = (\n' + ''.join(f'\t\t\t\t{r} /* {f} */,\n' for f, (r, b) in files.items()) + f'\t\t\t\t{XCA} /* Assets.xcassets */,\n\t\t\t\t{PLIST} /* Info.plist */,\n\t\t\t); path = Stoklore; sourceTree = "<group>"; }};\n')
o.append(f'\t\t{PG} /* Products */ = {{isa = PBXGroup; children = (\n\t\t\t\t{APP} /* Stoklore.app */,\n\t\t\t); name = Products; sourceTree = "<group>"; }};\n/* End PBXGroup section */\n\n/* Begin PBXNativeTarget section */\n')
o.append(f'\t\t{T} /* Stoklore */ = {{isa = PBXNativeTarget; buildConfigurationList = {CL_T}; buildPhases = (\n\t\t\t\t{SRC} /* Sources */,\n\t\t\t\t{FW} /* Frameworks */,\n\t\t\t\t{RES} /* Resources */,\n\t\t\t); buildRules = (\n\t\t\t); dependencies = (\n\t\t\t); name = Stoklore; productName = Stoklore; productReference = {APP} /* Stoklore.app */; productType = "com.apple.product-type.application"; }};\n/* End PBXNativeTarget section */\n\n/* Begin PBXProject section */\n')
o.append(f'\t\t{P} /* Project object */ = {{isa = PBXProject; attributes = {{BuildIndependentTargetsInParallel = 1; LastSwiftUpdateCheck = 1600; LastUpgradeCheck = 1600; }}; buildConfigurationList = {CL_P}; compatibilityVersion = "Xcode 14.0"; developmentRegion = en; hasScannedForEncodings = 0; knownRegions = (\n\t\t\t\ten,\n\t\t\t\tBase,\n\t\t\t); mainGroup = {G}; productRefGroup = {PG} /* Products */; projectDirPath = ""; projectRoot = ""; targets = (\n\t\t\t\t{T} /* Stoklore */,\n\t\t\t); }};\n/* End PBXProject section */\n\n')
o.append(f'/* Begin PBXResourcesBuildPhase section */\n\t\t{RES} /* Resources */ = {{isa = PBXResourcesBuildPhase; buildActionMask = 2147483647; files = (\n\t\t\t\t{XCA_B} /* Assets.xcassets in Resources */,\n\t\t\t\t{ASSETS_B} /* assets in Resources */,\n\t\t\t); runOnlyForDeploymentPostprocessing = 0; }};\n/* End PBXResourcesBuildPhase section */\n\n')
o.append(f'/* Begin PBXSourcesBuildPhase section */\n\t\t{SRC} /* Sources */ = {{isa = PBXSourcesBuildPhase; buildActionMask = 2147483647; files = (\n' + ''.join(f'\t\t\t\t{b} /* {f} in Sources */,\n' for f, (r, b) in files.items()) + '\t\t\t); runOnlyForDeploymentPostprocessing = 0; };\n/* End PBXSourcesBuildPhase section */\n\n/* Begin XCBuildConfiguration section */\n')
common = 'ALWAYS_SEARCH_USER_PATHS = NO; CLANG_ENABLE_MODULES = YES; ENABLE_STRICT_OBJC_MSGSEND = YES; ENABLE_USER_SCRIPT_SANDBOXING = YES; GCC_NO_COMMON_BLOCKS = YES; IPHONEOS_DEPLOYMENT_TARGET = 16.0; SDKROOT = iphoneos; SWIFT_VERSION = 5.0;'
o.append(f'\t\t{DBG_P} /* Debug */ = {{isa = XCBuildConfiguration; buildSettings = {{{common} DEBUG_INFORMATION_FORMAT = dwarf; ONLY_ACTIVE_ARCH = YES; SWIFT_OPTIMIZATION_LEVEL = "-Onone"; SWIFT_ACTIVE_COMPILATION_CONDITIONS = DEBUG; ENABLE_TESTABILITY = YES; }}; name = Debug; }};\n')
o.append(f'\t\t{REL_P} /* Release */ = {{isa = XCBuildConfiguration; buildSettings = {{{common} DEBUG_INFORMATION_FORMAT = "dwarf-with-dsym"; SWIFT_COMPILATION_MODE = wholemodule; VALIDATE_PRODUCT = YES; }}; name = Release; }};\n')
tgt = 'ASSETCATALOG_COMPILER_APPICON_NAME = AppIcon; CODE_SIGN_STYLE = Automatic; CURRENT_PROJECT_VERSION = 1; MARKETING_VERSION = 3.5; INFOPLIST_FILE = Stoklore/Info.plist; GENERATE_INFOPLIST_FILE = NO; LD_RUNPATH_SEARCH_PATHS = ("$(inherited)", "@executable_path/Frameworks"); PRODUCT_BUNDLE_IDENTIFIER = com.stoklore.app; PRODUCT_NAME = "$(TARGET_NAME)"; SWIFT_EMIT_LOC_STRINGS = NO; TARGETED_DEVICE_FAMILY = "1,2";'
o.append(f'\t\t{DBG_T} /* Debug */ = {{isa = XCBuildConfiguration; buildSettings = {{{tgt} }}; name = Debug; }};\n\t\t{REL_T} /* Release */ = {{isa = XCBuildConfiguration; buildSettings = {{{tgt} }}; name = Release; }};\n/* End XCBuildConfiguration section */\n\n/* Begin XCConfigurationList section */\n')
o.append(f'\t\t{CL_P} /* Build configuration list for PBXProject "Stoklore" */ = {{isa = XCConfigurationList; buildConfigurations = (\n\t\t\t\t{DBG_P} /* Debug */,\n\t\t\t\t{REL_P} /* Release */,\n\t\t\t); defaultConfigurationIsVisible = 0; defaultConfigurationName = Release; }};\n')
o.append(f'\t\t{CL_T} /* Build configuration list for PBXNativeTarget "Stoklore" */ = {{isa = XCConfigurationList; buildConfigurations = (\n\t\t\t\t{DBG_T} /* Debug */,\n\t\t\t\t{REL_T} /* Release */,\n\t\t\t); defaultConfigurationIsVisible = 0; defaultConfigurationName = Release; }};\n/* End XCConfigurationList section */\n\t}};\n\trootObject = {P} /* Project object */;\n}}\n')
os.makedirs('Stoklore.xcodeproj', exist_ok=True)
open('Stoklore.xcodeproj/project.pbxproj', 'w').write(''.join(o))
print(f'wrote Stoklore.xcodeproj ({len(swift)} Swift files + ../mobile/assets)')
