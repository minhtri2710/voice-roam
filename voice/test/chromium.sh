#!/bin/sh
# Chromium ($CHROMIUM) that makes no sound. A page may play once it was pressed on, as in Chrome on a desktop.
exec "$CHROMIUM" --autoplay-policy=document-user-activation-required --mute-audio "$@"
