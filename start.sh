#!/bin/bash
cd "$(dirname "$0")"

if [ ! -d "venv" ]; then
  python3 -m venv venv
  ./venv/bin/pip install -r requirements.txt
fi

echo ""
echo "  Friend Chat is starting..."
echo "  Open http://localhost:8080 in your browser"
echo "  Click \"Create new room\" or type any room code to start."
echo ""
echo "  For remote friends: expose port 8080 with ngrok:"
echo "    ngrok http 8080"
echo ""

./venv/bin/python server.py
