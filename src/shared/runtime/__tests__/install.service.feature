Feature: A clean install needs no C++ build tools
  `npm ci` runs `node-gyp rebuild` for any package that ships a `binding.gyp` without its own install script. That
  needs the Visual Studio C++ build tools on Windows, which developers may not have.

  Scenario: No locked package relies on npm's implicit node-gyp build
    Given the packages locked in "package-lock.json"
    Then none of them should ship a "binding.gyp" without an install script
