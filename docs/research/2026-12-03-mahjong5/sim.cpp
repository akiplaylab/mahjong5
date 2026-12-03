#include <algorithm>
#include <array>
#include <cassert>
#include <cstdint>
#include <iostream>
#include <vector>
using namespace std;
// rank 0..8 = 1..9, 9 = red dragon. 10=tenhou,11=chinroutou,12=both.
struct W {int han=0; unsigned y=0; bool chin=false;};
// bits: pinfu,tanyao,chun,toitoi,chanta,honroutou,junchan,honitsu
W score(array<int,4> h,int d){array<int,10> c{};for(int x:h)c[x]++;c[d]++;if(c[d]>4)return {};
for(int p=0;p<10;p++)if(c[p]>=2){c[p]-=2;int a[3],n=0;for(int i=0;i<10;i++)for(int j=0;j<c[i];j++)a[n++]=i;bool tri=a[0]==a[2],seq=a[2]<9&&a[1]==a[0]+1&&a[2]==a[1]+1;if(!tri&&!seq){c[p]+=2;continue;}
W w;auto terminal=[](int x){return x==0||x==8;};w.chin=terminal(p)&&terminal(a[0])&&terminal(a[1])&&terminal(a[2]);if(w.chin){w.han=11;return w;}
int han=1;unsigned y=0;auto add=[&](int bit,int v,bool ok){if(ok){han+=v;y|=1u<<bit;}};
bool ryan=false;if(seq&&p<9){for(int i=0;i<3;i++)if(a[i]==d){int lo=a[(i==0)?1:0],hi=a[(i==2)?1:2];ryan=(hi-lo==1&&lo!=0&&hi!=8);}}
bool hasChun=p==9||a[0]==9||a[2]==9;bool ts=seq&&(terminal(a[0])||terminal(a[2]));
add(0,1,ryan);add(1,1,p>=1&&p<=7&&a[0]>=1&&a[2]<=7);add(2,1,tri&&a[0]==9);add(3,2,tri);add(4,2,ts&&p==9);add(5,2,hasChun&&(terminal(p)||p==9)&&(terminal(a[0])||a[0]==9)&&(terminal(a[1])||a[1]==9)&&(terminal(a[2])||a[2]==9));add(6,3,ts&&terminal(p));add(7,3,hasChun&&(p<9||a[0]<9));w.han=han;w.y=y;return w;}
return {};}
struct Trans {W win; int next[5]; int n; int randnext[5]; unsigned future;};
struct State {array<int,4> h; unsigned mask; Trans t[10];};
vector<State> states;int idx[10000];
int key(array<int,4> h){return h[0]*1000+h[1]*100+h[2]*10+h[3];}
void init(int R){states.clear();fill(begin(idx),end(idx),-1);for(int a=0;a<R;a++)for(int b=a;b<R;b++)for(int c=b;c<R;c++)for(int d=c;d<R;d++){State s{};s.h={a,b,c,d};idx[key(s.h)]=states.size();states.push_back(s);}for(auto &s:states)for(int d=0;d<R;d++){auto &t=s.t[d];t.win=score(s.h,d);if(t.win.han){s.mask|=1u<<d;continue;}array<int,5> f={s.h[0],s.h[1],s.h[2],s.h[3],d};for(int j=0;j<5;j++){array<int,4> nh;int k=0;for(int m=0;m<5;m++)if(m!=j)nh[k++]=f[m];sort(nh.begin(),nh.end());int id=idx[key(nh)];t.randnext[j]=id;if(find(t.next,t.next+t.n,id)==t.next+t.n)t.next[t.n++]=id;}}
for(auto &s:states)for(int d=0;d<R;d++){auto &t=s.t[d];if(t.win.han)continue;for(int j=0;j<t.n;j++)t.future|=states[t.next[j]].mask;}}
inline int live(unsigned mask,const int *rem){int n=0;while(mask){int x=__builtin_ctz(mask);mask&=mask-1;n+=rem[x];}return n;}
struct RNG{uint64_t x;uint32_t next(){x^=x>>12;x^=x<<25;x^=x>>27;return (x*2685821657736338717ULL)>>32;}int pick(int n){uint32_t bound=uint32_t(-uint32_t(n))%n,v;do{v=next();}while(v<bound);return v%n;}};
int choose(const Trans&t,int strat,const int*rem,unsigned liveMask,int R,RNG&r){if(strat==0)return t.randnext[4];if(strat==1)return t.randnext[r.pick(5)];int best=-1, ids[5],n=0;for(int j=0;j<t.n;j++){int id=t.next[j];auto &s=states[id];int value=live(s.mask,rem)*100; if(value==0){for(int d=0;d<R;d++)if(rem[d]){unsigned after=liveMask;if(rem[d]==1)after&=~(1u<<d);if(s.t[d].future&after)value+=rem[d];}}if(value>best){best=value;n=0;}if(value==best)ids[n++]=id;}return ids[r.pick(n)];}
struct Stats {uint64_t outcome[13]{},y[8]{},tenpai=0, drawSum=0,normalHan=0, oldHan[10]{}, winWithChun=0;};
int main(int argc,char**argv){int N=argc>1?atoi(argv[1]):1000000;for(int R:{9,10}){init(R);int limits[5]={5,10,15,20,4*R-4};Stats stats[3][5];RNG wr{20261203u+uint64_t(R)},pr[3]={{1001},{1002},{1003}};for(int n=0;n<N;n++){int wall[40];for(int i=0;i<4*R;i++)wall[i]=i/4;for(int i=4*R-1;i>0;i--)swap(wall[i],wall[wr.pick(i+1)]);array<int,4> h={wall[0],wall[1],wall[2],wall[3]};sort(h.begin(),h.end());int initId=idx[key(h)];int rem0[10]{};unsigned mask0=(1u<<R)-1;for(int i=0;i<R;i++)rem0[i]=4;for(int x:h)if(--rem0[x]==0)mask0&=~(1u<<x);
for(int strat=0;strat<3;strat++){int id=initId,rem[10];copy(rem0,rem0+10,rem);unsigned lm=mask0;int li=0;for(int draw=1;draw<=limits[4];draw++){int d=wall[draw+3];if(--rem[d]==0)lm&=~(1u<<d);auto&t=states[id].t[d];if(t.win.han){int outcome=draw==1?(t.win.chin?12:10):t.win.han;bool chun=d==9||states[id].h[3]==9;for(;li<5;li++){auto&s=stats[strat][li];s.outcome[outcome]++;s.drawSum+=draw;s.winWithChun+=chun;if(outcome<=9){s.normalHan+=outcome;s.oldHan[outcome-((t.win.y&1)?1:0)]++;for(int j=0;j<8;j++)s.y[j]+=(t.win.y>>j)&1;}}break;}
id=choose(t,strat,rem,lm,R,pr[strat]);if(draw==limits[li]){auto&s=stats[strat][li];s.outcome[0]++;s.tenpai+=states[id].mask!=0;s.drawSum+=draw;if(++li==5)break;}}}}
for(int strat=0;strat<3;strat++)for(int li=0;li<5;li++){auto&s=stats[strat][li];uint64_t total=0;for(auto v:s.outcome)total+=v;assert(total==uint64_t(N));cout<<R<<","<<strat<<","<<limits[li]<<","<<N;for(auto v:s.outcome)cout<<","<<v;for(auto v:s.y)cout<<","<<v;cout<<","<<s.tenpai<<","<<s.drawSum<<","<<s.normalHan<<","<<s.winWithChun;for(auto v:s.oldHan)cout<<","<<v;cout<<"\n";}cerr<<"Done "<<R<<" ranks\n";}}
