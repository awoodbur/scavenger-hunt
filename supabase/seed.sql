-- Local development seed (runs on `supabase db reset`). Never run against production.
-- Creates a demo host (host@example.com / lantern-demo) owning the example hunt from
-- examples/lantern-trail.json. Hosted projects: sign up in the app and use "Import JSON" instead.

do $$
declare
  v_uid uuid := '11111111-1111-4111-8111-111111111111';
  v_hunt uuid;
begin
  insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
                          raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
                          confirmation_token, email_change, email_change_token_new, recovery_token)
  values ('00000000-0000-0000-0000-000000000000', v_uid, 'authenticated', 'authenticated', 'host@example.com',
          extensions.crypt('lantern-demo', extensions.gen_salt('bf')), now(),
          '{"provider":"email","providers":["email"]}', '{}', now(), now(), '', '', '', '')
  on conflict (id) do nothing;

  insert into auth.identities (id, user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
  values (gen_random_uuid(), v_uid, v_uid::text,
          jsonb_build_object('sub', v_uid::text, 'email', 'host@example.com', 'email_verified', true),
          'email', now(), now(), now())
  on conflict do nothing;

  insert into public.hunts (owner_id, title, description, settings)
  values (v_uid, 'The Lantern Trail',
          'A five-stop family hunt around the house and garden. Each clue card hides a code word.',
          '{"hints_enabled": true, "hint_penalty_seconds": 60, "wrong_penalty_seconds": 10,
            "teams": [{"name": "Red Foxes", "color": "#e4572e", "order_mode": "forward"},
                      {"name": "Blue Owls", "color": "#2e86ab", "order_mode": "reverse"}]}')
  returning id into v_hunt;

  insert into public.puzzles (hunt_id, position, title, content, answers, hint, setup_notes) values
    (v_hunt, 0, 'Where the Morning Begins',
     '<p>I have a face but never smile, and hands that never wave. Look beneath me where the hours are kept.</p>',
     array['Ember', 'embers'], 'Check the wall clock in the kitchen.',
     'Tape the card under the kitchen wall clock. Code word on card: EMBER.'),
    (v_hunt, 1, 'The Paper Forest',
     '<p>Thousands of leaves, yet no tree in sight. Find the one bound in <strong>green</strong>, third from the left.</p>',
     array['Compass'], 'Bookshelves are paper forests.',
     'Slip the card inside the third green book on the living-room shelf. Code: COMPASS.'),
    (v_hunt, 2, 'Cold Storage',
     '<p>I keep secrets chilled. Look for the jar that <em>doesn''t</em> belong.</p>',
     array['Polar Star', 'polarstar'], 'Open the fridge door, not the freezer.',
     'Put an empty jam jar on the top fridge shelf with the card inside. Code: POLAR STAR.'),
    (v_hunt, 3, 'Garden Guardian',
     '<p>I stand all day with a watering can and never tire. Whisper the word written on my boots.</p>',
     array['Thistle'], 'The garden gnome by the back door.',
     'Write THISTLE on masking tape and stick it to the gnome''s boots.'),
    (v_hunt, 4, 'The Final Light',
     '<p>Return to where the lanterns sleep. The last word waits in the box with a brass latch.</p>',
     array['Homeward'], 'The hallway cupboard with the camping gear.',
     'Place the latched box in the hallway cupboard with treats and the card: HOMEWARD.');
end $$;
