<?php
define('BASE_DIR',__DIR__);define('PROJECTS_DIR',BASE_DIR.'/projects');
define('UPLOADS_DIR',BASE_DIR.'/uploads');define('EXPORTS_DIR',BASE_DIR.'/exports');
define('TEMP_DIR',BASE_DIR.'/temp');define('JOBS_DIR',TEMP_DIR.'/jobs');
define('FFMPEG',trim(shell_exec('command -v ffmpeg')?:'ffmpeg'));
define('FFPROBE',trim(shell_exec('command -v ffprobe')?:'ffprobe'));
define('PHP_BIN',PHP_BINARY);define('PROXY_HEIGHT',480);define('PROXY_CRF',28);
define('FONT_FILE',current(array_filter(['/system/fonts/Roboto-Regular.ttf','/data/data/com.termux/files/usr/share/fonts/TTF/DejaVuSans.ttf','/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf'],'file_exists'))?:'');
foreach([PROJECTS_DIR,UPLOADS_DIR,EXPORTS_DIR,TEMP_DIR,JOBS_DIR] as $d)if(!is_dir($d))@mkdir($d,0775,true);
