' Chay web server Quote Manager an (dung cho Startup)
Set fso = CreateObject("Scripting.FileSystemObject")
dir = fso.GetParentFolderName(WScript.ScriptFullName)
Set sh = CreateObject("WScript.Shell")
sh.CurrentDirectory = dir
sh.Run "cmd /c node src\server.js >> data\server.log 2>&1", 0, False
