$ErrorActionPreference="Stop"
$root=Split-Path -Parent $PSScriptRoot
$infile=Join-Path $root 'iTeam-Lead.pptx'
$output=Join-Path $root 'iTeam-Lead с заметками.pptx'
$txt=Get-Content -Raw -LiteralPath (Join-Path $root 'Текст выступления.md') -Encoding UTF8
$sections=($txt.Trim() -split '(?m)^## ')[1..8]
$pp=New-Object -ComObject PowerPoint.Application
$doc=$pp.Presentations.Open($infile,-1,0,0)
$expected=@()
$total=0
try{
  if($doc.Slides.Count -ne 8) {throw 'Slide count'}
  for($i=1;$i -le 8;$i++){
    $s=$doc.Slides.Item($i)
    $paras=($sections[$i-1].Trim() -split '\r?\n\r?\n') | Select-Object -Skip 1
    $clean=@($paras | ForEach-Object {$_.Trim().Trim('*')})
    $combined=$clean -join "`r"
    $expected+=$combined
    $body=$s.NotesPage.Shapes.Placeholders.Item(2)
    if($body.PlaceholderFormat.Type -ne 2){ throw 'No notes body' }
    $body.TextFrame.TextRange.Text=$combined
    $tr=$body.TextFrame.TextRange
    $tr.Font.Name='Calibri'
    $tr.Font.Size=11
    $tr.ParagraphFormat.SpaceAfter=3
    $tr.ParagraphFormat.Bullet.Visible=0
    $words=0
    for($p=1;$p -le $paras.Count;$p++){
        if($paras[$p-1].StartsWith('*')){
            $pr=$tr.Paragraphs($p,1)
            $pr.Font.Italic=-1
            $pr.Font.Color.RGB=8736812
        }else{ $words+=($paras[$p-1] -split '\s+').Count }
    }
    $total+=$words
    Write-Output "Slide $i, $words spoken words"
  }
  $doc.SaveCopyAs($output,24)
} finally { $doc.Close() }
$check=$pp.Presentations.Open($output,-1,0,0)
try{
  for($i=1;$i -le 8;$i++){
    $slide=$check.Slides.Item($i)
    $body=$slide.NotesPage.Shapes.Placeholders.Item(2)
    if ($body.TextFrame.TextRange.Text.Trim() -cne $expected[$i-1].Trim()){ throw "Notes mismatch $i" }
    Write-Output "$i Notes height $([math]::Round($body.TextFrame.TextRange.BoundHeight)) / $($body.Height), shapes $($slide.Shapes.Count)"
  }
  Write-Output "Total $total words. Verified notes in PowerPoint. Links:"
  $check.Slides.Item(8).Hyperlinks | ForEach-Object {$_.Address}
}finally{$check.Close()}

