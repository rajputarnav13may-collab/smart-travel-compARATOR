# Deploying Smart Travel Cost Comparator

## Option A: PythonAnywhere (recommended, free, history is kept)
1. Sign up for a free account at pythonanywhere.com. Your site will be https://USERNAME.pythonanywhere.com
2. Files tab: upload `smart-travel-comparator.zip` to your home folder.
3. Consoles tab: open a Bash console and run:
       unzip smart-travel-comparator.zip
       python3.12 -m venv ~/travelenv
       source ~/travelenv/bin/activate
       pip install -r ~/smart-travel-comparator/requirements.txt
   (If python3.12 is not available, use the version offered in step 4.)
4. Web tab: Add a new web app > Manual configuration > pick the same Python version.
   - Source code: /home/USERNAME/smart-travel-comparator
   - Virtualenv: /home/USERNAME/travelenv
   - Click the WSGI configuration file link, delete everything and paste:
         import sys
         path = '/home/USERNAME/smart-travel-comparator'
         if path not in sys.path:
             sys.path.insert(0, path)
         from app import app as application
5. Click Reload, then open your site. Replace USERNAME everywhere with your username.
6. Free web apps expire after 1 month: open the Web tab each month and click the button to extend.

## Option B: Render
1. Create a GitHub repository and upload the contents of this project folder. Use the folder containing `app.py`, `requirements.txt`, `Procfile`, `templates/`, and `static/` as the repository root. Do not upload the nested `smart-travel-comparator/` folder; it is an older copy. Do not commit `.env` or `travel.db` (`.gitignore` excludes both).
2. In Render, choose **New > Web Service** and connect the GitHub repository.
3. Keep **Root Directory** blank if the project files are at the repository root. Use these settings:
   - Runtime: Python 3
   - Build command: `pip install -r requirements.txt`
   - Start command: `gunicorn app:app`
   - Instance type: Free for a demo
4. Click **Create Web Service** and wait for the first deploy to finish. Open the `onrender.com` URL shown on the service page.
5. AI Mode works without a key using a limited local parser. To enable broader Gemini-powered request understanding, add `GEMINI_API_KEY` in the service's **Environment** settings. Optionally set `GEMINI_MODEL` (default: `gemini-4-neon`). Never commit the key or put it in frontend JavaScript.
6. On Render's free service, the app may sleep when idle and its local SQLite history can be lost on restart or redeploy. For persistent history, attach a persistent disk if available on your plan, mount it at `/var/data`, and set `DB_PATH` to `/var/data/travel.db`.

## Notes
- Debug mode is off unless FLASK_DEBUG=1.
- The map uses free public OpenStreetMap, Photon and OSRM services: fine for a project or demo, not for heavy traffic.
