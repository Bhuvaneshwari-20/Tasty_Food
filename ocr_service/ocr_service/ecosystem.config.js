// pm2 config for the photo reader:  pm2 start ecosystem.config.js   then   pm2 save
// Runs the service from this folder's virtual environment (.venv, see README.txt) on 127.0.0.1:8002 (not reachable from the LAN).
const path = require('path');

const python = process.platform === 'win32'
  ? path.join(__dirname, '.venv', 'Scripts', 'python.exe')
  : path.join(__dirname, '.venv', 'bin', 'python');

module.exports = {
  apps: [{
    name: 'aravai-ocr',
    script: python,
    args: '-m uvicorn app:app --host 127.0.0.1 --port 8002',
    cwd: __dirname,
    interpreter: 'none',
    autorestart: true,
    max_restarts: 20,
    restart_delay: 3000,
  }],
};
