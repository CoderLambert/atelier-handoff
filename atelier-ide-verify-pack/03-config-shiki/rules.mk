# *.mk -> Shiki makefile grammar
CFLAGS += -Wall -O2

%.o: %.c
	$(CC) $(CFLAGS) -c $< -o $@
