Feature: Totalling a library asset's files (CLT-130)
  An asset's size is the sum of its stored files. A file stored before sizes were kept has no size: it is counted as
  unknown, never as 0 bytes. A slot without a file (no key) adds nothing.

  Scenario Outline: Files are totalled
    When the files "<files>" are totalled
    Then the total should be <bytes> bytes with <unknown> unknown

    Examples:
      | files                    | bytes | unknown |
      |                          | 0     | 0       |
      | a:300                    | 300   | 0       |
      | a:300, b:1000            | 1300  | 0       |
      | a:300, -, b:1000         | 1300  | 0       |
      | a:300, b:?               | 300   | 1       |
      | a:?, b:?, -              | 0     | 2       |
