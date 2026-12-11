@echo off
cd /d "%~dp0"
echo Building Buoy Bot with Blender 5.3, please wait...
"C:\Program Files\Blender Foundation\Blender 5.3\blender.exe" --background --factory-startup --python "blender\build_base.py" > "blender\build_log.txt" 2>&1
echo Finished. Exit code %errorlevel%
findstr /C:"BUOY" "blender\build_log.txt"
pause
