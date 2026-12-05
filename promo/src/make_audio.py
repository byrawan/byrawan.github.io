# Builds the reel's sound: low drone, ribbon whoosh, clock ticks, rising tension, the snip, and a shimmer at the end card.
import numpy as np, wave
SR=44100; T=15.0; n=int(SR*T); t=np.arange(n)/SR; out=np.zeros(n)
rng=np.random.default_rng(3)
def env(a,b,c,d):  # trapezoid 0→1 (a..b), hold, 1→0 (c..d)
    return np.clip((t-a)/(b-a+1e-9),0,1)*np.clip((d-t)/(d-c+1e-9),0,1)
def lp(x,k):  # one-pole low-pass
    y=np.empty_like(x); a=0.0
    for i,v in enumerate(x): a+=k*(v-a); y[i]=a
    return y
noise=rng.standard_normal(n)
# drone (fades in after the intro, swells into the cut)
dr=(np.sin(2*np.pi*55*t)+.6*np.sin(2*np.pi*82.4*t)+.3*np.sin(2*np.pi*110.3*t+np.sin(2*np.pi*.3*t)))
out+=dr*(.05+.12*np.clip((t-4)/7.5,0,1))*env(0.3,2.5,11.45,11.55)
# whoosh as the ribbon slides in
w=lp(noise,.08)*env(2.1,2.8,2.9,3.4); out+=w*.9
# soft thud when the bow lands
k=(t>3.45)&(t<3.9); out[k]+=.5*np.sin(2*np.pi*70*(t[k]-3.45))*np.exp(-(t[k]-3.45)*14)
# clock ticks every second 4.5..11.5, louder toward the end
for i,s in enumerate(np.arange(4.5,11.5,1.0)):
    for off,f,g in ((0,2600,1),(0.5,1800,.55)):
        a=s+off
        if a>11.4: continue
        m=(t>=a)&(t<a+.05); tt=t[m]-a; out[m]+=(.18+.06*i)*g*np.sin(2*np.pi*f*tt)*np.exp(-tt*120)
# heartbeat in the last 3 seconds
for s in (8.6,9.6,10.4,11.0):
    for off in (0,.22):
        a=s+off; m=(t>=a)&(t<a+.25); tt=t[m]-a; out[m]+=.55*np.sin(2*np.pi*48*tt)*np.exp(-tt*16)
# rising noise before the snip
r=lp(noise,.25)*np.clip((t-9.6)/1.85,0,1)**2*env(9.6,9.7,11.42,11.48); out+=r*.6
# snip (two metallic clicks)
for a in (11.36,11.47):
    m=(t>=a)&(t<a+.06); tt=t[m]-a
    out[m]+=.5*(np.sin(2*np.pi*6200*tt)+np.sin(2*np.pi*4100*tt)+.5*noise[m])*np.exp(-tt*90)
# impact + shimmer chord on the flash / end card
a=11.55; m=t>=a; tt=t[m]-a
out[m]+=.6*np.sin(2*np.pi*45*tt)*np.exp(-tt*5)
for f in (440,554.4,659.3,880,1108.7,1318.5):
    out[m]+=.07*np.sin(2*np.pi*f*tt+np.sin(2*np.pi*5*tt)*.3)*np.exp(-tt*.55)
out*=np.clip((T-t)/1.2,0,1)  # fade out
out/=np.max(np.abs(out))*1.12
st=np.stack([out,np.roll(out,90)],1)
with wave.open('reel_audio.wav','wb') as wf:
    wf.setnchannels(2); wf.setsampwidth(2); wf.setframerate(SR); wf.writeframes((st*32767).astype('<i2').tobytes())
print('ok')
