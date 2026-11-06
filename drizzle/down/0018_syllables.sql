-- Down of 0018_syllables: the language library's syllables (spec 019). Syllables are authored data; once any exist a
-- rollback past 0018 needs --allow-data-loss (their registry rows go with 0017's down).
-- guard: table syllables
DROP TABLE "syllables";
