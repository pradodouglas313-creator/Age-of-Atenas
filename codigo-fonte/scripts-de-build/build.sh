set -e
rm -rf /home/claude/build/app && cp -r /home/claude/src/app /home/claude/build/app
python3 /home/claude/work/patch_code.py /home/claude/build/app/app
cp /home/claude/work/age-enhancements.js /home/claude/work/age-arco.png /home/claude/work/age-flecha.png /home/claude/build/app/app/
for g in /home/claude/work/gods/*.png; do cp $g /home/claude/build/app/app/age-god-$(basename $g); done
for g in /home/claude/work/npcs/*.png; do cp $g /home/claude/build/app/app/age-npc-$(basename $g); done
python3 /home/claude/work/patch_data.py /home/claude/build/app
node --check /home/claude/build/app/app/age-enhancements.js
for f in /home/claude/build/app/app/code*.js; do node --check $f; done
echo BUILD OK
