Feature: A clean install needs no C++ build tools
  `npm ci` runs `node-gyp rebuild` for any package that ships a `binding.gyp` without its own install script, and
  install scripts may call node-gyp themselves. That needs the Visual Studio C++ build tools on Windows. Every
  package that runs code at install time must therefore be reviewed and allow-listed with a reason.

  Scenario: Every locked package that runs code at install time is reviewed
    Given the packages locked in "package-lock.json"
    Then every package that runs code at install time should be on the reviewed allow-list
    And every entry on the reviewed allow-list should still be locked

  Scenario Outline: The check catches every way a package can build natively
    Given a locked package "<name>" <lock>
    And on disk it <disk>
    Then the install check should report it as <verdict>

    Examples:
      | name           | lock                         | disk                                                          | verdict      |
      | native-a       | with no install flag         | ships a binding.gyp and no install script                     | a violation  |
      | native-b       | with an install script       | ships a binding.gyp and runs "prebuild-install \|\| node-gyp rebuild" on install | a violation |
      | native-c       | with an install script       | runs "node-gyp rebuild" on postinstall                        | a violation  |
      | native-d       | with an install script       | runs "node scripts/setup.js" on preinstall                    | a violation  |
      | native-e       | with an install script       | is missing                                                    | a violation  |
      | pure-js        | with no install flag         | has no binding.gyp and no install script                      | fine         |
      | esbuild        | with an install script       | runs "node install.js" on postinstall                         | fine         |
      | fsevents       | with an install script       | is missing                                                    | fine         |
      | @parcel/watcher | with an install script      | ships a binding.gyp and runs "node scripts/build-from-source.js" on install | fine |
