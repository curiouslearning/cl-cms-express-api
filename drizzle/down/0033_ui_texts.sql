-- Down of 0033_ui_texts: the parent app's UI text (Git Issue #43). Rolling back once UI text was imported or
-- translated needs --allow-data-loss, and the strings, translations, approvals and recording links are then lost
-- (import the app's en.json again after a re-deploy; translations come back only from the pre-deploy backup).
-- Their library_assets rows (asset_type ui_text) stay behind, and an image without UI text would put them in
-- snapshots, so delete them by hand after the rollback, with
-- delete from library_assets where asset_type = 'ui_text'
-- guard: table ui_texts
DROP TABLE "ui_texts";
