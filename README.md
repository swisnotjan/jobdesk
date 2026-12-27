# Jobdesk

[**Download Jobdesk 4.0.1 for Dia**](https://github.com/swisnotjan/jobdesk/releases/latest/download/Jobdesk.zip) · [Инструкция на русском](#установка)

Collect job listings from the current page, search saved jobs, track applications and draft cover letters in a browser sidebar. Jobdesk reads the page you open. It doesn't search every job board by itself. You review and submit applications.

## Install

Designed for **Dia on macOS 13+ with Apple Silicon**. The browser-only journal can work in other Chromium browsers with the Side Panel API. The bundled companion installer detects Dia. Other browsers and operating systems have not been verified for the full workflow.

1. Download **Jobdesk.zip** from Releases. GitHub’s automatic Source code archives omit the companion. Extract it to a permanent folder. Keep the extension in the same location.
2. Open `dia://extensions`, enable **Developer mode**, choose **Load unpacked** and select the **extension** folder containing manifest.json. Pin Jobdesk and open it from the toolbar.
3. Open a job listing page, click **Scrape current page** and allow access to the page if requested. Check the saved titles and links. Some sites limit access or change their layout. Try a single listing or add a URL manually if collection fails.
4. For automatic review, use **Set up Jobdesk**, extract **Install Jobdesk.zip**, and open **Install Jobdesk.app** once. The installer is ad hoc signed, not Apple-notarized. macOS may block it. Verify the release checksum and only proceed if you trust the source. Never disable system security. The first setup needs internet access to install Chromium.
5. Sign in with your own Codex account if prompted and add your CV in Settings. AI features depend on account access, model availability and usage limits. Check generated text before using it.

## Установка

[Скачать ZIP с готовым расширением](https://github.com/swisnotjan/jobdesk/releases/latest/download/Jobdesk.zip). Полный комплект рассчитан на **Dia, macOS 13 или новее и Mac с процессором Apple Silicon**. В других Chromium-браузерах с боковой панелью может работать сам журнал. Установщик помощника ищет расширение в Dia.

1. Распакуйте Jobdesk.zip в постоянную папку. В архивах Source code нет установщика помощника.
2. Откройте `dia://extensions`, включите режим разработчика, нажмите **Load unpacked** и выберите папку **extension** с файлом manifest.json. Закрепите Jobdesk и откройте боковую панель.
3. Откройте страницу со списком вакансий и нажмите **Scrape current page**. Разрешите доступ к сайту, если браузер его запросит. Проверьте названия и ссылки в журнале. Если сайт ограничивает сбор, откройте отдельную вакансию или добавьте ссылку вручную.
4. Для автоматической оценки нажмите **Set up Jobdesk**, распакуйте Install Jobdesk.zip и один раз запустите Install Jobdesk.app. Приложение не прошло нотариальную проверку Apple. Если macOS блокирует запуск, сверьте контрольную сумму и продолжайте только при доверии к источнику. Не отключайте защиту системы. При первом запуске помощник скачает Chromium.
5. Войдите в собственную учётную запись Codex и добавьте резюме в Settings. Доступность ИИ зависит от моделей и лимитов аккаунта. Проверяйте черновики и отправляйте отклики самостоятельно.

## Privacy and updates / Данные и обновления

Jobdesk uses tab and site access to read listings and fill forms. Setup can request access to all HTTPS sites. Native Messaging connects to a local helper on 127.0.0.1:18765. The helper keeps data under `~/Library/Application Support/Jobdesk`. Automatic reviews and drafts can send CV, instructions and vacancy text to Codex. The journal lives in the browser profile. Export it in Settings before removing or moving the extension. To update, replace the files in the same folder and click Reload.

Расширение запрашивает доступ к вкладкам и сайтам для чтения вакансий и заполнения форм. При настройке возможен запрос доступа ко всем HTTPS-сайтам. Помощник сохраняет копию журнала на Mac. При автоматической оценке и подготовке писем резюме, инструкции и тексты вакансий могут передаваться в Codex. Перед удалением или переносом экспортируйте журнал в Settings. Для обновления замените файлы в той же папке и нажмите Reload.

## Development

Use Node.js 23+ and Python 3.11. Run from the repository root:

```sh
npm ci --prefix tests
node --test tests/*.mjs
python3 -m unittest discover -s tests
```

The extension runs directly from extension/. To rebuild the optional installer on an Apple Silicon Mac, install the arm64 Codex CLI under /opt/homebrew (see the binary path in build_companion.py), then run:

```sh
python3 -m venv data/reader-runtime
data/reader-runtime/bin/python -m pip install playwright==1.64.1 pyinstaller==6.22.3
data/reader-runtime/bin/python build_companion.py
```

Vendor notices are under extension/vendor and in CODEX-LICENSE. Never distribute a working profile, data directory or local.json.
