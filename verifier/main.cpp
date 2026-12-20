// Independent SA-PROOF-1 verifier. C++17 + OpenSSL 3; no network or wallet.
#include <openssl/evp.h>
#include <openssl/pem.h>
#include <array>
#include <fstream>
#include <iostream>
#include <memory>
#include <regex>
#include <sstream>
#include <stdexcept>
#include <string>
#include <vector>
using std::string;
void require(bool b,const char* m){if(!b)throw std::runtime_error(m);}
string read(const char* path,size_t max){std::ifstream f(path,std::ios::binary);require(bool(f),"cannot open input");string s(max+1,'\0');f.read(s.data(),s.size());s.resize(f.gcount());require(s.size()<=max,"input too large");return s;}
string hex(const unsigned char* p,size_t n){string r;const char*d="0123456789abcdef";for(size_t i=0;i<n;i++){r+=d[p[i]>>4];r+=d[p[i]&15];}return r;}
bool matches(const string&s,const char* p){return std::regex_match(s,std::regex(p));}
std::vector<unsigned char> unhex(const string&s){require(s.size()%2==0&&matches(s,"[0-9a-f]+"),"invalid hex");std::vector<unsigned char> r;for(size_t i=0;i<s.size();i+=2)r.push_back(std::stoi(s.substr(i,2),nullptr,16));return r;}
string digest(const string&s){std::array<unsigned char,32> d{};unsigned int n=0;require(EVP_Digest(s.data(),s.size(),d.data(),&n,EVP_sha256(),nullptr)==1&&n==32,"hash failure");return hex(d.data(),n);}
long long number(const string&s){require(matches(s,"0|[1-9][0-9]{0,15}"),"noncanonical integer");return std::stoll(s);}
std::vector<string> split(const string&s,char sep){std::vector<string> r;std::stringstream ss(s);string x;while(std::getline(ss,x,sep))r.push_back(x);return r;}
string join(const std::vector<string>&a,size_t start,size_t end){string s;for(size_t i=start;i<end;i++)s+=a[i]+"\n";return s;}
bool check_sig(const string&pem,const string&sig,const string&msg){
 std::unique_ptr<BIO,decltype(&BIO_free)> bio(BIO_new_mem_buf(pem.data(),pem.size()),BIO_free);
 std::unique_ptr<EVP_PKEY,decltype(&EVP_PKEY_free)> key(PEM_read_bio_PUBKEY(bio.get(),nullptr,nullptr,nullptr),EVP_PKEY_free);
 require(key&&EVP_PKEY_id(key.get())==EVP_PKEY_ED25519,"trusted key must be Ed25519");
 std::unique_ptr<EVP_MD_CTX,decltype(&EVP_MD_CTX_free)> ctx(EVP_MD_CTX_new(),EVP_MD_CTX_free);
 auto bytes=unhex(sig);
 require(ctx&&EVP_DigestVerifyInit(ctx.get(),nullptr,nullptr,nullptr,key.get())==1,"signature init failed");
 return EVP_DigestVerify(ctx.get(),bytes.data(),bytes.size(),reinterpret_cast<const unsigned char*>(msg.data()),msg.size())==1;
}
int main(int argc,char**argv){
 try {
   require(argc==3,"usage: sa-verify <receipt.sa-proof> <trusted-issuer.pem>");
   const auto raw=read(argv[1],8192);require(!raw.empty()&&raw.back()=='\n',"invalid line ending");
   for(unsigned char c:raw)require(c=='\n'||(c>=32&&c<=126),"non-ASCII input");
   const auto a=split(raw,'\n');require(a.size()==16&&a[0]=="SA-PROOF-1","invalid format");
   const char* fields[]={"mode","created","head","count","root","signature","index","claim","program","amount","status","confirmations","pool","salt","path"};
   std::vector<string> v;for(size_t i=0;i<15;i++){string prefix=string(fields[i])+"=";require(a[i+1].rfind(prefix,0)==0,"unexpected field");v.push_back(a[i+1].substr(prefix.size()));}
   const auto&mode=v[0]; const auto&root=v[4]; const auto&status=v[10];
   require(mode=="demo"||mode=="testnet","invalid network");
   require(matches(v[1],"[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}\\.[0-9]{3}Z"),"invalid timestamp");
   require(matches(v[2],"[0-9a-f]{64}")&&matches(root,"[0-9a-f]{64}")&&matches(v[5],"[0-9a-f]{128}")&&matches(v[13],"[0-9a-f]{64}"),"invalid digest");
   auto n=number(v[3]),pos=number(v[6]),amount=number(v[9]);require(n>0&&n<=1000000&&pos<n&&amount>0&&amount<=2100000000000000LL,"invalid bounds");
   const char*uuid="[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
   require(matches(v[7],uuid)&&matches(v[8],uuid),"invalid claim/program");
   bool pending=status=="pending"&&v[11]=="-1"&&v[12]=="none";
   bool simulated=mode=="demo"&&status=="simulated"&&v[11]=="0"&&v[12]=="simulated";
   bool verified=mode=="testnet"&&status=="verified"&&number(v[11])>0&&number(v[11])<=9007199254740991LL&&(v[12]=="orchard"||v[12]=="ironwood");
   require(pending||simulated||verified,"invalid settlement status");
   require(v[14].empty()||matches(v[14],"[0-9a-f]{64}(,[0-9a-f]{64})*"),"invalid path encoding");
   auto siblings=split(v[14],',');size_t step=0;
   string h=digest("SA-LEAF-1\n"+join(a,8,15));
   while(n>1){require(step<siblings.size(),"proof path too short");auto s=siblings[step++];require(!(pos%2==0&&pos+1==n)||s==h,"invalid odd-node duplication");
     h=pos%2==0?digest("SA-NODE-1\n"+h+"\n"+s+"\n"):digest("SA-NODE-1\n"+s+"\n"+h+"\n");pos/=2;n=(n+1)/2;}
   require(step==siblings.size()&&h==root,"Merkle root mismatch");
   require(check_sig(read(argv[2],4096),v[5],join(a,0,6)),"issuer signature mismatch");
   std::cout<<"VALID signed inclusion proof\nNetwork: "<<mode<<"\nStatus: "<<status<<"\nAmount (zatoshis): "<<amount<<"\nRoot: "<<root<<"\nNot independent evidence of blockchain payment.\n";return 0;
 }catch(const std::exception&e){std::cerr<<"INVALID: "<<e.what()<<"\n";return 1;}
}
