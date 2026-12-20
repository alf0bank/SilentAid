CXX ?= c++
CXXFLAGS ?= -std=c++17 -O2 -Wall -Wextra -Wpedantic
OPENSSL_CFLAGS := $(shell pkg-config --cflags openssl)
OPENSSL_LIBS := $(shell pkg-config --libs openssl)
sa-verify: main.cpp
	$(CXX) $(CXXFLAGS) $(OPENSSL_CFLAGS) main.cpp -o sa-verify $(OPENSSL_LIBS)
clean:
	rm -f sa-verify
