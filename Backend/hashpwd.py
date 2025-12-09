# -*- coding: utf-8 -*-

import bcrypt

password = b"Hello123!"
hashed = bcrypt.hashpw(password, bcrypt.gensalt())
print(hashed)

