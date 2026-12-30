"""The icon: the green screen in its dark frame, torn in the middle."""
import cv2,numpy as np,struct,os
S=1024; a=np.zeros((S,S,4),np.float32); y,x=np.mgrid[0:S,0:S].astype(np.float32)
def box(x0,y0,x1,y1,r,br=None):
    m=np.zeros((S,S),np.uint8); br=br or r; cv2.rectangle(m,(x0+r,y0),(x1-r,y1),255,-1); cv2.rectangle(m,(x0,y0+r),(x1,y1-br),255,-1); cv2.rectangle(m,(x0,y0+r),(x0+br,y1-r),255,-1)
    for cx,cy,q in ((x0+r,y0+r,r),(x1-r,y0+r,r),(x0+r,y1-r,r),(x1-br,y1-br,br)): cv2.circle(m,(cx,cy),q,255,-1)
    if br>r: k=np.zeros_like(m); k[y1-br:y1+1,x1-br:x1+1]=1; c=np.zeros_like(m); cv2.circle(c,(x1-br,y1-br),br,255,-1); m[(k>0)&(c==0)]=0
    return m.astype(np.float32)[...,None]/255
def lay(m,c): a[...,:3]=a[...,:3]*(1-m)+np.array(c,np.float32)[::-1]*m if not isinstance(c,np.ndarray) else a[...,:3]*(1-m)+c*m; a[...,3:]=np.maximum(a[...,3:],m*255)
lay(box(40,70,984,954,110,300),(22,21,18))
g=1.12-.55*(((x-540)/620)**2+((y-430)/520)**2); green=np.stack([48*g,196*g,86*g+20],-1).clip(0,255).astype(np.float32)[...,[0,1,2]]
t=560; dx=np.where(y<t,-60*np.exp(-(t-y)/20),215*np.exp(-(y-t)/95)); m=((x-dx>190)&(x-dx<880)&(y>190)&(y<800)).astype(np.float32)[...,None]
h=((y-t)/215+.98)%1*6; rb=np.stack([np.clip(2-np.abs(h-4),0,1),np.clip(2-np.abs(h-2),0,1),np.clip(np.abs(h-3)-1,0,1)],-1); k=(np.where(y>=t,np.exp(-((y-t)/150)**2.2),0)*.95)[...,None]
clip=((x>150)&(x<900)).astype(np.float32)[...,None]; lay(m*clip,(green*(1-k)+rb*240*k).astype(np.float32)); lay(((np.abs(y-t)<5)&(x>150)&(x<900)).astype(np.float32)[...,None],(10,10,12)); c=np.zeros((S,S),np.uint8); cv2.circle(c,(105,250),27,255,-1); lay(c.astype(np.float32)[...,None]/255,(224,40,30))
im=np.clip(a,0,255).astype(np.uint8); here=os.path.dirname(os.path.abspath(__file__)); cv2.imwrite(os.path.join(here,'icon.png'),cv2.resize(im,(512,512),interpolation=cv2.INTER_AREA)); e=[]
for s in (16,20,24,32,40,48,64,128,256): e.append((s,cv2.imencode('.png',cv2.resize(im,(s,s),interpolation=cv2.INTER_AREA))[1].tobytes()))
o=struct.pack('<HHH',0,1,len(e)); at=6+16*len(e)
for s,b in e: o+=struct.pack('<BBBBHHII',s%256,s%256,0,0,1,32,len(b),at); at+=len(b)
open(os.path.join(here,'icon.ico'),'wb').write(o+b''.join(b for _,b in e))
