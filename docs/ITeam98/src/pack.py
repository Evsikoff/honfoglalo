from pathlib import Path
from zipfile import ZipFile, ZIP_DEFLATED
import re, struct
from xml.etree import ElementTree as ET
root=Path(__file__).resolve().parents[1]
src=root.parent/'presentation'
slide_bytes=[(root/'PNG'/f'{i:02}.png').read_bytes() for i in range(1,9)]
assert slide_bytes[0]==(src/'assets/slide1-bios.png').read_bytes()
assert all(struct.unpack('>II',data[16:24])==(1920,1080) for data in slide_bytes)
with ZipFile(root/'iTeam-Lead-PNG.zip','w',ZIP_DEFLATED) as z:
    for i, data in enumerate(slide_bytes,1):
        z.writestr(f'{i:02}.png',data)
ppt=root/'iTeam-Lead.pptx'
def hitbox(idx,x,y,w,h):
    return f'''<p:sp><p:nvSpPr><p:cNvPr id="{idx}" name="Telegram {idx}"><a:hlinkClick r:id="rId3" tooltip="Написать в Telegram"/></p:cNvPr><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="{round(x*9525)}" y="{round(y*9525)}"/><a:ext cx="{round(w*9525)}" cy="{round(h*9525)}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:solidFill><a:srgbClr val="FFFFFF"><a:alpha val="0"/></a:srgbClr></a:solidFill><a:ln><a:noFill/></a:ln></p:spPr></p:sp>'''.encode()
with ZipFile(next(src.glob('*.pptx'))) as template,ZipFile(ppt,'w',ZIP_DEFLATED) as z:
    for part in template.namelist():
        data=template.read(part)
        m=re.fullmatch(r'ppt/media/image(\d+)\.png',part)
        if m: data=slide_bytes[int(m[1])-1]
        if part=='ppt/slides/slide8.xml':
            data=data.replace(b'</p:spTree>',hitbox(3,869,588,202,38)+hitbox(4,499,420,98,29)+b'</p:spTree>')
        if part=='ppt/slides/_rels/slide8.xml.rels':
            data=data.replace(b'</Relationships>',b'<Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="https://t.me/evsikoff" TargetMode="External"/></Relationships>')
        z.writestr(part,data)
with ZipFile(ppt) as z,ZipFile(root/'iTeam-Lead-PNG.zip') as png:
    assert z.testzip()==png.testzip()==None
    assert len(png.namelist())==8
    for part in z.namelist():
        if part.endswith(('.xml','.rels')): ET.fromstring(z.read(part))
    for i in range(1,9):
        assert z.read(f'ppt/media/image{i}.png')==png.read(f'{i:02}.png')
        assert f'../media/image{i}.png'.encode() in z.read(f'ppt/slides/_rels/slide{i}.xml.rels')
    print('8 x 1920x1080 verified, PNG archive and PPTX match, cover byte identical.')

