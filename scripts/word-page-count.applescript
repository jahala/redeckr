-- Ask the Microsoft Word on this machine how many pages a document prints to.
--
-- This is where the page counts recorded in scripts/make-corpus.mjs come from.
-- A converter can only be held to "within a page of what the desktop printed"
-- if something actually printed it, and the only authority on that is Word's
-- own pagination — not the converter's, and not a number someone typed.
--
-- Three things make the measurement trustworthy. Word is handed a copy in a
-- temporary directory, never the file itself: opening a document makes Word
-- drop an owner file (`~$name.docx`) beside it, and the corpus is not a place
-- for litter. Documents are addressed by name rather than by index, because an
-- already-open document does not become `document 1` when it is opened again —
-- the reason an earlier version of this script reported one document's count
-- for all of them. And Word repaginates in the background, so the statistic is
-- read repeatedly until two consecutive answers agree.
--
-- Run: osascript scripts/word-page-count.applescript <file.docx> [...]
--      (macOS with Microsoft Word installed; prints "<name><tab><pages>" per
--       document and leaves the files it measured untouched)

on leafOf(posixPath)
  tell application "System Events" to return name of disk item posixPath
end leafOf

on pageCountOf(posixPath)
  set leaf to leafOf(posixPath)
  -- The copy and Word's owner file are left in the system scratch directory,
  -- which the system reaps; a measuring script has no business deleting things.
  set copyPath to (do shell script "mktemp -d") & "/" & leaf
  do shell script "cp " & quoted form of posixPath & " " & quoted form of copyPath
  tell application "Microsoft Word"
    if exists document leaf then close document leaf saving no
    open (POSIX file copyPath) read only true add to recent files false
    if not (exists document leaf) then error "Word did not open " & leaf
    set doc to document leaf
    repaginate doc
    set pages to (compute statistics doc statistic statistic pages)
    repeat 60 times
      delay 0.5
      set again to (compute statistics doc statistic statistic pages)
      if again = pages then exit repeat
      set pages to again
    end repeat
    close doc saving no
  end tell
  return leaf & tab & pages
end pageCountOf

on run argv
  set answers to {}
  repeat with posixPath in argv
    set end of answers to pageCountOf(posixPath as text)
  end repeat
  set text item delimiters to linefeed
  return answers as text
end run
